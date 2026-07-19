import AllowedEmail from "./AllowedEmail";

function parseEmailList(value: string | undefined): string[] {
    return (value ?? "")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
}

/**
 * One-time bootstrap: makes sure every email from the legacy ALLOWED_EMAILS/
 * ADMIN_EMAILS env vars exists in the AllowedEmail collection, which is now
 * the actual source of truth (managed via /api/admin). Uses $setOnInsert so
 * it only fills in emails that are missing - safe to run on every server
 * start, and never overwrites a role change made later through the admin
 * panel.
 */
export async function seedAllowedEmails(): Promise<void> {
    const allowedEmails = parseEmailList(process.env.ALLOWED_EMAILS);
    const adminEmails = new Set(parseEmailList(process.env.ADMIN_EMAILS));

    await Promise.all(
        allowedEmails.map((email) =>
            AllowedEmail.findOneAndUpdate(
                { email },
                { $setOnInsert: { email, role: adminEmails.has(email) ? "admin" : "staff" } },
                { upsert: true }
            )
        )
    );
}
