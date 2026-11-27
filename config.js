import yargs from 'yargs'
import 'dotenv/config'

const cliArgs = yargs(process.argv.slice(2))
    .option('email', { type: 'string', describe: 'Raleys account email address' })
    .option('password', { type: 'string', describe: 'Raleys account password' })
    .option('headless', { type: 'boolean', default: true, describe: 'Run browser in headless mode' })
    .option('minStartDelay', { type: 'number', describe: 'Minimum random delay before starting the script in milliseconds (default 0)', alias: 'minstartdelay' })
    .option('maxStartDelay', { type: 'number', describe: 'Maximum random delay before starting the script in milliseconds (default 0)', alias: 'maxstartdelay' })
    .option('minRequestDelay', { type: 'number', describe: 'Minimum random delay between clip requests in milliseconds (default 1000)', alias: 'minrequestdelay' })
    .option('maxRequestDelay', { type: 'number', describe: 'Maximum random delay between clip requests in milliseconds (default 5000)', alias: 'maxrequestdelay' })
    .option('saveCookies', { type: 'boolean', describe: 'Save cookies to disk after login (default false)', alias: 'savecookies' })
    .option('loadCookies', { type: 'boolean', describe: 'Load cookies from disk instead of logging in (default false)', alias: 'loadcookies' })
    .option('cookiesFile', { type: 'string', describe: 'Path to cookies JSON file (default ./cookies.json)', alias: 'cookiesfile' })
    .option('asyncClipping', { type: 'boolean', describe: 'Enable async clipping mode. Wont wait for the previous clip request to finish before starting the next one (default false)', alias: 'asyncclipping' })
    .help()
    .parseSync()

function getConfig() {
    const getEnvNumber = (key, fallback) => process.env[key] !== undefined ? parseInt(process.env[key], 10) : fallback
    const getEnvString = (key, fallback) => process.env[key] !== undefined ? process.env[key] : fallback
    const getEnvBoolean = (key, fallback = false) => {
        const val = process.env[key]
        if (val === undefined) return fallback
        return ['true', '1', 'yes'].includes(String(val).toLowerCase())
    }

    return {
        email: cliArgs.email || process.env.RALEYS_EMAIL,
        password: cliArgs.password || process.env.RALEYS_PASSWORD,
        headless: cliArgs.headless,
        minStartDelay: cliArgs.minStartDelay ?? getEnvNumber('MIN_START_DELAY', 0),
        maxStartDelay: cliArgs.maxStartDelay ?? getEnvNumber('MAX_START_DELAY', 0),
        minRequestDelay: cliArgs.minRequestDelay ?? getEnvNumber('MIN_REQUEST_DELAY', 1000),
        maxRequestDelay: cliArgs.maxRequestDelay ?? getEnvNumber('MAX_REQUEST_DELAY', 5000),
        saveCookies: cliArgs.saveCookies ?? getEnvBoolean('SAVE_COOKIES', false),
        loadCookies: cliArgs.loadCookies ?? getEnvBoolean('LOAD_COOKIES', false),
        cookiesFile: cliArgs.cookiesFile || getEnvString('COOKIES_FILE', './cookies.json'),
        asyncClipping: cliArgs.asyncClipping ?? getEnvBoolean('ASYNC_CLIPPING', false),
        logFile: getEnvString('LOG_FILE', 'autoclip.log'),
        logMaxSize: getEnvNumber('LOG_MAX_SIZE', 1024 * 1024),
        smtpHost: getEnvString('SMTP_HOST', ''),
        smtpPort: getEnvNumber('SMTP_PORT', 587),
        smtpSecure: getEnvBoolean('SMTP_SECURE', false),
        smtpUser: getEnvString('SMTP_USER', ''),
        smtpPass: getEnvString('SMTP_PASS', ''),
        alertTo: getEnvString('ALERT_TO', ''),
        alertFrom: getEnvString('ALERT_FROM', getEnvString('SMTP_USER', '')),
        emailOnSuccess: getEnvBoolean('EMAIL_ON_SUCCESS', true),
        loginDebugEnabled: getEnvBoolean('LOGIN_DEBUG_ENABLED', true),
        loginDebugDir: getEnvString('LOGIN_DEBUG_DIR', './debug')
    }
}

export const config = getConfig()
