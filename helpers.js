export const sleep = (ms) => new Promise((res) => setTimeout(res, ms))
export const randomSleep = (min, max) => sleep(Math.floor(Math.random() * (max - min + 1)) + min)
export const timestamp = () => new Date().toISOString().replace('T', ' ').replace('Z', '')

export function toFileSafeFragment(value) {
    return String(value).replace(/[^a-zA-Z0-9-_]/g, '_')
}
