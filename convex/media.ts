import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { logAudit, requirePermission, CONTENT_PERMISSIONS } from "./auth";

export const list = query({
    args: { folder: v.optional(v.string()) },
    handler: async (ctx, args) => {
        let mediaQuery;
        if (args.folder) {
            mediaQuery = ctx.db
                .query("media")
                .withIndex("by_folder", (q) => q.eq("folder", args.folder));
        } else {
            mediaQuery = ctx.db.query("media");
        }
        const items = await mediaQuery.order("desc").collect();
        return await Promise.all(
            items.map(async (item) => {
                const url = await ctx.storage.getUrl(item.storageId);
                return { ...item, url: url || item.url };
            })
        );
    },
});

export const upload = mutation({
    args: {
        storageId: v.string(),
        name: v.string(),
        type: v.union(v.literal("image"), v.literal("video")),
        folder: v.optional(v.string()),
        size: v.optional(v.number()),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, ...CONTENT_PERMISSIONS);
        const { adminToken, ...mediaArgs } = args;
        const url = await ctx.storage.getUrl(args.storageId);
        const id = await ctx.db.insert("media", {
            ...mediaArgs,
            url: url || undefined,
            uploadedAt: Date.now(),
        });
        await logAudit(ctx, adminToken, "media.upload", args.name, `Type: ${args.type}`);
        return id;
    },
});

export const rename = mutation({
    args: {
        id: v.id("media"),
        name: v.string(),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, ...CONTENT_PERMISSIONS);
        await ctx.db.patch(args.id, { name: args.name });
    },
});

export const remove = mutation({
    args: {
        id: v.id("media"),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, ...CONTENT_PERMISSIONS);
        const item = await ctx.db.get(args.id);
        if (item) {
            await ctx.storage.delete(item.storageId);
            await ctx.db.delete(args.id);
            await logAudit(ctx, args.adminToken, "media.delete", item.name);
        }
    },
});

export const generateUploadUrl = mutation({
    args: { adminToken: v.string() },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, ...CONTENT_PERMISSIONS);
        return await ctx.storage.generateUploadUrl();
    },
});
