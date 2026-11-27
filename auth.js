import axios from 'axios'
import { Cookie, CookieJar } from 'tough-cookie'
import { wrapper } from 'axios-cookiejar-support'
import fs from 'fs/promises'
import { config } from './config.js'
import { appendLog } from './reporting.js'
import { getLoginCookiesFromBrowser } from './login.js'
import { fetchOffers } from './offers.js'

function isNextAuthSessionCookieName(name) {
    if (!name) return false
    return (
        /^__Secure-next-auth\.session-token$/i.test(name) ||
        /^__Host-next-auth\.session-token$/i.test(name) ||
        /^next-auth\.session-token$/i.test(name) ||
        /^__Secure-authjs\.session-token$/i.test(name) ||
        /^__Host-authjs\.session-token$/i.test(name) ||
        /^authjs\.session-token$/i.test(name)
    )
}

/** Raley's often persists storefront auth as Fieldera FLDR cookies without exporting a next-auth.* cookie name into Puppeteer's cookie list. */
function cookieArrayHasFldrWebAuth(cookies) {
    if (!Array.isArray(cookies)) return false
    return cookies.some((c) => c?.name === 'FLDR.Auth' && String(c.value ?? '').length >= 64)
}

function validateCookieCollection(cookies) {
    if (!Array.isArray(cookies) || cookies.length === 0) {
        return false
    }
    const now = Date.now() / 1000
    const sessionCandidates = cookies.filter((cookie) => {
        if (!cookie?.name || !cookie?.value) return false
        if (cookie.expires && cookie.expires > 0 && cookie.expires < now) return false
        return true
    })
    if (sessionCandidates.length === 0) return false
    if (sessionCandidates.some((cookie) => isNextAuthSessionCookieName(cookie.name))) return true
    return cookieArrayHasFldrWebAuth(sessionCandidates)
}

function setCookiesToJar(jar, cookies, url) {
    cookies.forEach(({ name, value, domain, path, expires, httpOnly, secure }) => {
        // tough-cookie throws on a cookie with no name
        if (!name) return
        const expiresToken = expires && expires > 0 ? `Expires=${new Date(expires * 1000).toUTCString()};` : ''
        jar.setCookieSync(
            `${name}=${value}; Domain=${domain}; Path=${path}; ${expiresToken} ${httpOnly ? 'HttpOnly;' : ''} ${secure ? 'Secure;' : ''}`,
            url
        )
    })
}

function buildRalleysClient(cookies) {
    const jar = new CookieJar()
    setCookiesToJar(jar, cookies, 'https://www.raleys.com')
    const browserLikeHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: 'https://www.raleys.com/'
    }
    const client = wrapper(axios.create({
        baseURL: 'https://www.raleys.com',
        jar,
        withCredentials: true,
        headers: browserLikeHeaders
    }))
    return { client, jar }
}

function getCookiesFromJar(jar) {
    const serialized = jar.serializeSync()
    return (serialized.cookies || []).flatMap((cookie) => {
        const parsed = Cookie.fromJSON(cookie)
        // Covers both Max-Age and Expires; Infinity or undefined means a session cookie
        const expiryTime = parsed.expiryTime(parsed.creation) ?? Infinity
        if (expiryTime <= Date.now()) return []
        return [{
            name: cookie.key,
            value: cookie.value,
            domain: cookie.domain,
            path: cookie.path || '/',
            expires: expiryTime === Infinity ? -1 : Math.floor(expiryTime / 1000),
            httpOnly: Boolean(cookie.httpOnly),
            secure: Boolean(cookie.secure)
        }]
    })
}

async function loadCookiesFromDisk() {
    const cookieFile = await fs.readFile(config.cookiesFile, 'utf-8')
    const parsed = JSON.parse(cookieFile)
    if (!validateCookieCollection(parsed)) {
        throw new Error(
            'Cookie file exists but does not contain recognizable auth material (NextAuth session cookie or FLDR.Auth). Re-run visible login to refresh cookies.'
        )
    }
    await appendLog('INFO', `Loaded and validated cookies from ${config.cookiesFile}`)
    return parsed
}

async function saveCookiesToDisk(cookies) {
    await fs.writeFile(config.cookiesFile, JSON.stringify(cookies, null, 2), 'utf-8')
    await appendLog('INFO', `Saved cookies to ${config.cookiesFile}`)
}

async function renewSession(client) {
    try {
        const response = await client.get('/api/auth/session')
        if (!response.data?.user) {
            await appendLog('WARN', 'Session renewal returned no signed-in user.')
        }
    } catch (error) {
        await appendLog('WARN', `Session renewal failed: ${error.message}`)
    }
}

export async function getAuthenticatedClient() {
    let cookies

    if (config.loadCookies) {
        try {
            cookies = await loadCookiesFromDisk()
        } catch (error) {
            await appendLog('WARN', `Failed to load cookies: ${error.message}.`)
        }
    }

    if (!cookies) {
        if (config.headless) {
            throw new Error(`No valid cookies available in headless mode. Export fresh cookies to ${config.cookiesFile} and run with --loadCookies true.`)
        }
        cookies = await getLoginCookiesFromBrowser()
        if (config.saveCookies) {
            await saveCookiesToDisk(cookies)
        }
    }

    let { client, jar } = buildRalleysClient(cookies)

    try {
        await fetchOffers(client)
        await appendLog('INFO', 'Authenticated API access verified.')
    } catch (error) {
        const status = error.response?.status
        const isUnauthorized = status === 401 || status === 403
        if (!isUnauthorized) throw error

        await appendLog('WARN', 'Loaded cookies were unauthorized.')
        if (config.headless) {
            throw new Error('Loaded cookies are unauthorized in headless mode. Refresh cookies manually (run with --headless false), then retry headless run.')
        }
        await appendLog('WARN', 'Re-authenticating via browser login in non-headless mode.')
        cookies = await getLoginCookiesFromBrowser()
        if (config.saveCookies) {
            await saveCookiesToDisk(cookies)
        }
        ;({ client, jar } = buildRalleysClient(cookies))
        await fetchOffers(client)
        await appendLog('INFO', 'Authenticated API access verified after re-login.')
    }

    if (config.saveCookies) {
        await renewSession(client)
        const refreshedCookies = getCookiesFromJar(jar)
        if (validateCookieCollection(refreshedCookies)) {
            await saveCookiesToDisk(refreshedCookies)
            await appendLog('INFO', 'Refreshed cookie file from current authenticated session.')
        } else {
            await appendLog('WARN', 'Kept the existing cookie file: the current session has no usable auth cookie.')
        }
    }

    return client
}
