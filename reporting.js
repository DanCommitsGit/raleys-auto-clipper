import nodemailer from 'nodemailer'
import fs from 'fs/promises'
import { config } from './config.js'
import { timestamp } from './helpers.js'

export async function appendLog(level, message) {
    const line = `[${timestamp()}] [${level}] ${message}`
    const outputFn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log
    outputFn(level === 'INFO' ? `[Info] ${message}` : level === 'WARN' ? `[Warn] ${message}` : `[Error] ${message}`)
    await fs.appendFile(config.logFile, `${line}\n`, 'utf-8')
}

export async function trimLogIfNeeded() {
    try {
        const stat = await fs.stat(config.logFile)
        if (stat.size <= config.logMaxSize) {
            return
        }

        const content = await fs.readFile(config.logFile, 'utf-8')
        const lines = content.split(/\r?\n/).filter(Boolean)
        const keptLines = lines.slice(-20)
        await fs.writeFile(config.logFile, `${keptLines.join('\n')}\n`, 'utf-8')
        await appendLog('INFO', `Log exceeded ${config.logMaxSize} bytes and was trimmed to the newest 20 lines.`)
    } catch (error) {
        if (error.code !== 'ENOENT') {
            await appendLog('WARN', `Unable to trim log file: ${error.message}`)
        }
    }
}

async function readLogContent() {
    try {
        return await fs.readFile(config.logFile, 'utf-8')
    } catch (error) {
        if (error.code === 'ENOENT') return 'No logfile generated.'
        return `Could not read logfile: ${error.message}`
    }
}

export async function sendRunEmail({ success, errorMessage }) {
    const smtpReady = config.smtpHost && config.smtpUser && config.smtpPass && config.alertTo && config.alertFrom
    if (!smtpReady) {
        await appendLog('WARN', 'Email notification skipped because SMTP or alert settings are missing.')
        return
    }

    const subject = success ? 'Raleys Auto Clipper: Run Succeeded' : 'Raleys Auto Clipper: Run Failed'
    const logContent = await readLogContent()
    const failureText = String(errorMessage || '')
    const looksLikeAuthFailure = /cookie|cookies|login|captcha|unauthorized|headless mode requires cookie auth|manual login/i.test(failureText)
    const recoveryInstructions = looksLikeAuthFailure
        ? `\n\nCookie recovery steps:\n1) Re-run in visible mode to re-establish auth cookies:\n   node index.js --headless false --loadCookies true --saveCookies true\n2) Complete Sign In + CAPTCHA, then navigate back to home while logged in.\n3) Resume normal automated run:\n   node index.js --headless true --loadCookies true --saveCookies true\n`
        : ''
    const bodyPrefix = success
        ? 'Run completed successfully.'
        : `Run failed with error: ${errorMessage}${recoveryInstructions}`

    const transporter = nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure,
        auth: {
            user: config.smtpUser,
            pass: config.smtpPass
        }
    })

    if (success && !config.emailOnSuccess) {
        await appendLog('INFO', 'Success email disabled; skipping success notification.')
        return
    }

    await transporter.sendMail({
        from: config.alertFrom,
        to: config.alertTo,
        subject,
        text: `${bodyPrefix}\n\nLog output:\n${logContent}`
    })
    await appendLog('INFO', `Email sent to ${config.alertTo} with run status "${success ? 'success' : 'failure'}".`)
}

export async function cleanupLogFile() {
    try {
        await fs.unlink(config.logFile)
        console.log(`[Info] Deleted logfile ${config.logFile}`)
    } catch (error) {
        if (error.code !== 'ENOENT') {
            console.warn(`[Warn] Failed to delete logfile ${config.logFile}: ${error.message}`)
        }
    }
}
