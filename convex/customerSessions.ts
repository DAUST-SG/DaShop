// Customer login sessions. Login and signup issue a random token; every customer
// function takes that token and looks the user up here, so the browser can never
// claim to be someone else by sending their user id.
import type { Id, Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function generateToken(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createSession(ctx: MutationCtx, userId: Id<"users">): Promise<string> {
    const now = Date.now();
    // Housekeeping: drop this user's expired sessions.
    const existing = await ctx.db
        .query("userSessions")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
    for (const s of existing) {
        if (s.expiresAt < now) await ctx.db.delete(s._id);
    }
    const token = generateToken();
    await ctx.db.insert("userSessions", { token, userId, createdAt: now, expiresAt: now + SESSION_TTL_MS });
    return token;
}

// The signed-in user, or null if the token is missing, unknown or expired.
export async function getSessionUser(
    ctx: QueryCtx | MutationCtx,
    token: string | undefined,
): Promise<Doc<"users"> | null> {
    if (!token) return null;
    const session = await ctx.db
        .query("userSessions")
        .withIndex("by_token", (q) => q.eq("token", token))
        .first();
    if (!session || session.expiresAt < Date.now()) return null;
    return await ctx.db.get(session.userId);
}

export async function deleteSession(ctx: MutationCtx, token: string): Promise<void> {
    const session = await ctx.db
        .query("userSessions")
        .withIndex("by_token", (q) => q.eq("token", token))
        .first();
    if (session) await ctx.db.delete(session._id);
}

export async function deleteAllSessions(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
    const sessions = await ctx.db
        .query("userSessions")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
    for (const s of sessions) await ctx.db.delete(s._id);
}
