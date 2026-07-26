import WordDownloadUsage from "./WordDownloadUsage";

// CloudConvert's free tier resets at 10 credits/day; a PDF->Word conversion
// (import + convert + export tasks) costs 5 credits, so that's 2 conversions
// a day. Overridable via env in case the plan changes without a code change.
export const DAILY_WORD_DOWNLOAD_LIMIT = Number(process.env.WORD_DOWNLOAD_DAILY_LIMIT ?? 3);

function todayKey(): string {
    return new Date().toISOString().slice(0, 10); // "YYYY-MM-DD", UTC
}

export async function getWordDownloadQuota(): Promise<{ used: number; limit: number; remaining: number }> {
    const usage = await WordDownloadUsage.findOne({ date: todayKey() });
    const used = usage?.count ?? 0;
    return { used, limit: DAILY_WORD_DOWNLOAD_LIMIT, remaining: Math.max(0, DAILY_WORD_DOWNLOAD_LIMIT - used) };
}

/**
 * Atomically claims one of today's conversions before we spend a CloudConvert
 * credit on it - returns false (claiming nothing) if today's quota is
 * already used up, so the caller can bail out before calling CloudConvert.
 */
export async function claimWordDownload(): Promise<boolean> {
    const date = todayKey();
    const existing = await WordDownloadUsage.findOneAndUpdate(
        { date, count: { $lt: DAILY_WORD_DOWNLOAD_LIMIT } },
        { $inc: { count: 1 } },
        { new: true }
    );
    if (existing) return true;

    // No document for today yet - create it, guarding against a race with
    // another request doing the same via the unique index on `date`.
    try {
        await WordDownloadUsage.create({ date, count: 1 });
        return true;
    } catch {
        // Lost the race - a document now exists, retry the atomic increment once.
        const retried = await WordDownloadUsage.findOneAndUpdate(
            { date, count: { $lt: DAILY_WORD_DOWNLOAD_LIMIT } },
            { $inc: { count: 1 } },
            { new: true }
        );
        return Boolean(retried);
    }
}
