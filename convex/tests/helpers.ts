/// <reference types="vite/client" />
import type { TestConvex } from "convex-test";
import type schema from "../schema";

// Inserts an adminUsers row plus a live session for it; returns the session token.
export async function makeAdmin(
    t: TestConvex<typeof schema>,
    permissions: string[],
): Promise<string> {
    const token = `tok_${Math.random().toString(36).slice(2)}${Date.now()}`;
    await t.run(async (ctx) => {
        const now = Date.now();
        const adminUserId = await ctx.db.insert("adminUsers", {
            email: `${token}@test.local`,
            name: "Test Admin",
            passwordHash: "x",
            permissions,
            isActive: true,
            createdAt: now,
        });
        await ctx.db.insert("adminSessions", {
            token,
            expiresAt: now + 30 * 60 * 1000,
            createdAt: now,
            adminUserId,
            permissions,
        });
    });
    return token;
}
