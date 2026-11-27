import puppeteer from 'puppeteer-extra'
import fs from 'fs/promises'
import { config } from './config.js'
import { sleep, toFileSafeFragment } from './helpers.js'
import { appendLog } from './reporting.js'

async function captureLoginDebugArtifacts(page, label) {
    if (!config.loginDebugEnabled) return
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const slug = toFileSafeFragment(label)
    const baseName = `login-debug-${stamp}-${slug}`
    const htmlPath = `${config.loginDebugDir}/${baseName}.html`
    const screenshotPath = `${config.loginDebugDir}/${baseName}.png`
    const metaPath = `${config.loginDebugDir}/${baseName}.txt`

    await fs.mkdir(config.loginDebugDir, { recursive: true })
    const pageUrl = page.url()
    const pageTitle = await page.title().catch(() => '(unable to read title)')
    const pageHtml = await page.content()
    const pageState = await page.evaluate(() => {
        const nextRoot = document.querySelector('#__next')
        return {
            readyState: document.readyState,
            bodyClassName: document.body?.className ?? '',
            nextChildCount: nextRoot?.childElementCount ?? -1,
            scriptCount: document.scripts?.length ?? -1
        }
    }).catch(() => ({
        readyState: '(unavailable)',
        bodyClassName: '(unavailable)',
        nextChildCount: -1,
        scriptCount: -1
    }))
    const visibleText = await page.evaluate(() => document.body?.innerText?.slice(0, 4000) || '').catch(() => '')
    const debugState = page.__loginDebugState || { consoleMessages: [], pageErrors: [], failedRequests: [] }

    await fs.writeFile(htmlPath, pageHtml, 'utf-8')
    await page.screenshot({ path: screenshotPath, fullPage: true })
    await fs.writeFile(
        metaPath,
        `URL: ${pageUrl}\nTitle: ${pageTitle}\nReadyState: ${pageState.readyState}\nBodyClass: ${pageState.bodyClassName}\nNextChildCount: ${pageState.nextChildCount}\nScriptCount: ${pageState.scriptCount}\n\nConsoleMessages:\n${debugState.consoleMessages.join('\n') || '(none)'}\n\nPageErrors:\n${debugState.pageErrors.join('\n') || '(none)'}\n\nFailedRequests:\n${debugState.failedRequests.join('\n') || '(none)'}\n\nVisibleText(first 4000 chars):\n${visibleText}\n`,
        'utf-8'
    )
    await appendLog('WARN', `Login debug artifacts saved: ${htmlPath}, ${screenshotPath}, ${metaPath}`)
}

async function typeLikeHuman(page, selector, text) {
    await page.click(selector, { clickCount: 3 })
    await page.keyboard.press('Backspace')
    for (const char of text) {
        await page.type(selector, char)
        await sleep(Math.floor(Math.random() * 120) + 40)
    }
}

async function clickFirstSelector(page, selectors, timeout = 6000) {
    const interval = 250
    const maxAttempts = Math.ceil(timeout / interval)
    for (let i = 0; i < maxAttempts; i++) {
        for (const selector of selectors) {
            const element = await page.$(selector)
            if (!element) continue
            try {
                await page.evaluate((sel) => {
                    const el = document.querySelector(sel)
                    if (el) {
                        el.scrollIntoView({ block: 'center', inline: 'center' })
                    }
                }, selector)
                await page.click(selector)
                return selector
            } catch {
                continue
            }
        }
        await sleep(interval)
    }
    throw new Error(`Unable to find/click any selector: ${selectors.join(', ')}`)
}

async function readNextAuthSessionPayload(page) {
    return page.evaluate(async () => {
        try {
            const response = await fetch('/api/auth/session', {
                credentials: 'include',
                headers: { Accept: 'application/json' }
            })
            if (!response.ok) {
                return { ok: false, status: response.status }
            }
            const data = await response.json()
            return { ok: true, data }
        } catch (error) {
            return { ok: false, error: String(error?.message || error) }
        }
    })
}

function nextAuthSessionHasUser(payload) {
    const user = payload?.data?.user
    return Boolean(user && (user.email || user.name || user.id))
}

async function waitForLoginFormOrThrow(page, timeout = 180000) {
    await page.waitForFunction(() => {
        const emailInput = document.querySelector('#email, input[type="email"], input[name="email"], input[autocomplete="username"]')
        const passwordInput = document.querySelector('#password, input[type="password"], input[name="password"], input[autocomplete="current-password"]')
        return !!emailInput && !!passwordInput
    }, { timeout })
}

async function waitForManualLoginCompletion(page, timeoutMs = 300000) {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
        const currentUrl = page.url()
        if (/\/login|\/sign-in/i.test(currentUrl)) {
            await sleep(1000)
            continue
        }
        const payload = await readNextAuthSessionPayload(page)
        if (payload?.ok && nextAuthSessionHasUser(payload)) {
            return await page.cookies()
        }
        await sleep(1000)
    }
    return null
}

async function enableRememberMeIfPresent(page) {
    const toggled = await page.evaluate(() => {
        const candidates = Array.from(
            document.querySelectorAll('input[type="checkbox"], button[role="switch"], [role="checkbox"]')
        )
        const textFor = (el) => {
            const id = el.getAttribute('id')
            const labelByFor = id ? document.querySelector(`label[for="${id}"]`)?.textContent || '' : ''
            const parentText = el.closest('label, div, span, p')?.textContent || ''
            const aria = el.getAttribute('aria-label') || ''
            const name = el.getAttribute('name') || ''
            return `${labelByFor} ${parentText} ${aria} ${name}`.toLowerCase()
        }

        const rememberCandidate = candidates.find((el) => {
            const text = textFor(el)
            return /remember|save login|save sign|keep me|stay signed/i.test(text)
        })
        if (!rememberCandidate) return false

        const isInput = rememberCandidate.tagName.toLowerCase() === 'input'
        const isChecked = isInput
            ? rememberCandidate.checked
            : rememberCandidate.getAttribute('aria-checked') === 'true'
        if (isChecked) return true

        rememberCandidate.click()
        return true
    }).catch(() => false)

    if (toggled) {
        await appendLog('INFO', 'Enabled remember-me/save-login toggle.')
    } else {
        await appendLog('INFO', 'Remember-me/save-login toggle not found; continuing.')
    }
}

export async function getLoginCookiesFromBrowser() {
    if (!config.email || !config.password) {
        throw new Error('Missing credentials for browser login.')
    }

    await appendLog('INFO', 'Starting browser login flow...')
    const browser = await puppeteer.launch({
        headless: config.headless
    })
    try {
        const page = await browser.newPage()
        await page.evaluateOnNewDocument(() => {
            Object.defineProperty(navigator, 'webdriver', { get: () => false })
        })
        page.__loginDebugState = {
            consoleMessages: [],
            pageErrors: [],
            failedRequests: []
        }
        page.on('console', (msg) => {
            if (page.__loginDebugState.consoleMessages.length < 80) {
                const location = msg.location()
                const locText = location?.url ? ` (${location.url}:${location.lineNumber ?? 0})` : ''
                page.__loginDebugState.consoleMessages.push(`[${msg.type()}] ${msg.text()}${locText}`)
            }
        })
        page.on('pageerror', (err) => {
            if (page.__loginDebugState.pageErrors.length < 80) {
                page.__loginDebugState.pageErrors.push(err.message)
            }
        })
        page.on('requestfailed', (req) => {
            if (page.__loginDebugState.failedRequests.length < 120) {
                page.__loginDebugState.failedRequests.push(`${req.failure()?.errorText ?? 'requestfailed'} ${req.method()} ${req.url()}`)
            }
        })
        page.on('response', (res) => {
            if (res.status() >= 400 && page.__loginDebugState.failedRequests.length < 120) {
                page.__loginDebugState.failedRequests.push(`HTTP ${res.status()} ${res.request().method()} ${res.url()}`)
            }
        })
        await page.setViewport({ width: 1366, height: 900 })
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36')
        await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' })
        await appendLog('INFO', 'Navigating to raleys.com...')
        await page.goto('https://www.raleys.com/', { waitUntil: 'domcontentloaded', timeout: 45000 })

        await appendLog('INFO', 'Manual login assist enabled. Please click Sign In to open the login form.')
        await waitForLoginFormOrThrow(page, 180000)
        await appendLog('INFO', 'Login form detected. Filling email/password and enabling remember login if available...')
        await clickFirstSelector(page, ['#email', 'input[type="email"]', 'input[name="email"]', 'input[autocomplete="username"]'])
        await typeLikeHuman(page, '#email, input[type="email"], input[name="email"], input[autocomplete="username"]', config.email)
        await clickFirstSelector(page, ['#password', 'input[type="password"]', 'input[name="password"]', 'input[autocomplete="current-password"]'])
        await typeLikeHuman(page, '#password, input[type="password"], input[name="password"], input[autocomplete="current-password"]', config.password)
        await enableRememberMeIfPresent(page)
        await appendLog(
            'INFO',
            'Please solve captcha, submit login, then stay on www.raleys.com until your account session is fully active (home or offers page while signed in).'
        )
        const manualCookies = await waitForManualLoginCompletion(page, 300000)
        if (!manualCookies) {
            await captureLoginDebugArtifacts(page, 'manual-login-timeout')
            throw new Error(
                'Timed out waiting for a signed-in NextAuth session. After submitting login, stay on www.raleys.com until the site shows you as signed in (session may take a few seconds after FLDR cookies appear).'
            )
        }
        await appendLog('INFO', 'Manual login completed; auth cookies captured.')
        return manualCookies
    } catch (error) {
        try {
            const page = (await browser.pages())[0]
            if (page) {
                await captureLoginDebugArtifacts(page, `exception-${error?.name ?? 'unknown'}`)
            }
        } catch (captureError) {
            await appendLog('WARN', `Failed to capture login debug artifacts during exception handling: ${captureError.message}`)
        }
        throw error
    } finally {
        await browser.close()
    }
}
