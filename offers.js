import { config } from './config.js'
import { randomSleep } from './helpers.js'
import { appendLog } from './reporting.js'

export async function fetchOffers(raleysClient) {
    const response = await raleysClient.get('/api/offers/get-offers?offset=0&rows=999&clipped=Unclipped')
    return response.data?.data || []
}

async function clipOffer(raleysClient, offer) {
    try {
        const offerId = offer.ExtPromotionId
        const offerType = offer.ExtBadgeTypeCode
        const isCoupon = offerType === 'mfg'
        await raleysClient.post(`/api/offers/accept${isCoupon ? '-coupons' : ''}`, { offerId, offerType })
        return offer
    } catch (error) {
        error.offer = offer
        throw error
    }
}

export async function clipAllOffers(raleysClient) {
    const offersUnfiltered = await fetchOffers(raleysClient)
    const offers = offersUnfiltered.filter((offer) => !offer.IsAccepted)

    await appendLog('INFO', `${offers.length} offer${offers.length === 1 ? '' : 's'} found`)
    let successfulClips = 0
    const clipTasks = []

    for (const [i, offer] of offers.entries()) {
        const headline = `${offer.Headline ?? ''} ${offer.SubHeadline?.replace(/[\r\n]+/g, ' ') ?? ''}`.trim()
        if (!offer?.ExtPromotionId || !offer?.ExtBadgeTypeCode) {
            await appendLog('WARN', 'Invalid offer data detected. Skipping.')
            continue
        }

        await appendLog('INFO', `Clipping ${offer.ExtBadgeTypeCode === 'mfg' ? 'Coupon' : offer.ExtBadgeTypeCode}: ${headline}`)
        if (config.asyncClipping) {
            clipTasks.push(clipOffer(raleysClient, offer).then(() => ({ offer })))
        } else {
            await clipOffer(raleysClient, offer).then(async () => {
                successfulClips++
                await appendLog('INFO', `Clipped ${offer.ExtBadgeTypeCode === 'mfg' ? 'Coupon' : offer.ExtBadgeTypeCode}: ${headline}`)
            }).catch(async (error) => {
                await appendLog('WARN', `Error clipping offer "${offer?.Headline}": ${error.response?.data?.message ?? 'Unknown error'}`)
            })

            if (i < offers.length - 1) {
                await randomSleep(config.minRequestDelay, config.maxRequestDelay)
            }
        }
    }

    if (config.asyncClipping && offers.length > 0) {
        await appendLog('INFO', 'Async clipping results:')
        const results = await Promise.allSettled(clipTasks)
        for (const result of results) {
            if (result.status === 'fulfilled') {
                const { offer } = result.value
                const headline = `${offer.Headline ?? ''} ${offer.SubHeadline?.replace(/[\r\n]+/g, ' ') ?? ''}`.trim()
                successfulClips++
                await appendLog('INFO', `Clipped ${offer.ExtBadgeTypeCode === 'mfg' ? 'Coupon' : offer.ExtBadgeTypeCode}: ${headline}`)
            } else {
                const { offer, response } = result.reason
                await appendLog('WARN', `Error clipping ${offer.ExtBadgeTypeCode === 'mfg' ? 'Coupon' : offer.ExtBadgeTypeCode} "${offer?.Headline}": ${response?.data?.message ?? 'Unknown error'}`)
            }
        }
    }

    if (offers.length === 0) {
        await appendLog('INFO', 'No offers available to be clipped. Program exiting.')
    } else {
        await appendLog('INFO', `Done! ${successfulClips} offer${successfulClips === 1 ? '' : 's'} clipped. ${offers.length - successfulClips} offer${offers.length - successfulClips === 1 ? '' : 's'} failed.`)
    }
}
