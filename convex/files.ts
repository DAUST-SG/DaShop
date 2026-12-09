import { mutation } from "./_generated/server";
import { v } from "convex/values";
import { requirePermission, CONTENT_PERMISSIONS } from "./auth";

export const generateUploadUrl = mutation({
    args: { adminToken: v.string() },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, ...CONTENT_PERMISSIONS);
        return await ctx.storage.generateUploadUrl();
    },
});
