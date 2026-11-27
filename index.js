import { config } from './config.js'
import { sleep } from './helpers.js'
import { appendLog, trimLogIfNeeded, sendRunEmail, cleanupLogFile } from './reporting.js'
import { getAuthenticatedClient } from './auth.js'
import { clipAllOffers } from './offers.js'

async function run() {
    if (config.headless && !config.loadCookies) {
        throw new Error('Headless mode requires cookie auth. Set --loadCookies true and provide a valid cookies file.')
    }
    if (!config.headless && !config.loadCookies && (!config.email || !config.password)) {
        throw new Error('Missing credentials for non-headless login: provide --email and --password or set .env, or use --loadCookies true.')
    }

    const chosenDelay = Math.round(Math.random() * (config.maxStartDelay - config.minStartDelay + 1) + config.minStartDelay)
    await appendLog('INFO', `Waiting ${chosenDelay}ms before starting...`)
    await sleep(chosenDelay)

    const raleysClient = await getAuthenticatedClient()
    await clipAllOffers(raleysClient)
}

let runError = null
let runSuccessful = false

try {
    await run()
    runSuccessful = true
} catch (error) {
    runError = error
    await appendLog('ERROR', error?.stack || error?.message || 'Unknown runtime error')
    process.exitCode = 1
} finally {
    await trimLogIfNeeded()
    try {
        await sendRunEmail({
            success: runSuccessful,
            errorMessage: runError?.message || 'Unknown error'
        })
    } catch (emailError) {
        await appendLog('ERROR', `Failed to send notification email: ${emailError.message}`)
    }
    await cleanupLogFile()
}
