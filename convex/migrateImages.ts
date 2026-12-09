import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

// One-off migration: product data saved before the move to the current Convex
// deployment still holds full file URLs on the old deployment. This copies each
// of those files into this deployment's storage and rewrites the URLs, so the
// old deployment can be retired without breaking images.
//
// Run (dry run first):
//   npx convex run --prod migrateImages:run '{"dryRun": true}'
//   npx convex run --prod migrateImages:run '{}'

export const DEFAULT_OLD_HOST = "dependable-octopus-848.convex.cloud";

const TABLES = ["products", "productSets", "collections", "orders", "media", "siteSettings"] as const;
const tableValidator = v.union(...TABLES.map((t) => v.literal(t)));
type Table = (typeof TABLES)[number];

export function collectUrls(value: unknown, host: string, out: Set<string>): void {
    if (typeof value === "string") {
        if (value.startsWith(`https://${host}/`)) out.add(value);
    } else if (Array.isArray(value)) {
        for (const item of value) collectUrls(item, host, out);
    } else if (value && typeof value === "object") {
        for (const item of Object.values(value)) collectUrls(item, host, out);
    }
}

export function replaceUrls(value: unknown, mapping: Record<string, string>): unknown {
    if (typeof value === "string") return mapping[value] ?? value;
    if (Array.isArray(value)) return value.map((item) => replaceUrls(item, mapping));
    if (value && typeof value === "object") {
        const result: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value)) result[key] = replaceUrls(item, mapping);
        return result;
    }
    return value;
}

export const findRefs = internalQuery({
    args: { table: tableValidator, host: v.string() },
    handler: async (ctx, args) => {
        const docs = await ctx.db.query(args.table as Table).collect();
        const refs: { id: string; urls: string[] }[] = [];
        for (const doc of docs) {
            const urls = new Set<string>();
            const { _id, _creationTime, ...fields } = doc;
            collectUrls(fields, args.host, urls);
            if (urls.size > 0) refs.push({ id: _id, urls: [...urls] });
        }
        return refs;
    },
});

export const rewriteDoc = internalMutation({
    args: {
        table: tableValidator,
        id: v.string(),
        pairs: v.array(v.object({ from: v.string(), to: v.string() })),
    },
    handler: async (ctx, args) => {
        const id = ctx.db.normalizeId(args.table as Table, args.id);
        if (!id) return false;
        const doc = await ctx.db.get(id);
        if (!doc) return false;
        const mapping = Object.fromEntries(args.pairs.map((p) => [p.from, p.to]));
        const { _id, _creationTime, ...fields } = doc as Record<string, unknown>;
        const patch: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(fields)) {
            const next = replaceUrls(value, mapping);
            if (JSON.stringify(next) !== JSON.stringify(value)) patch[key] = next;
        }
        if (Object.keys(patch).length === 0) return false;
        await ctx.db.patch(id, patch as never);
        return true;
    },
});

export const run = internalAction({
    args: { dryRun: v.optional(v.boolean()), oldHost: v.optional(v.string()) },
    handler: async (ctx, args) => {
        const host = args.oldHost ?? DEFAULT_OLD_HOST;
        const found: { table: Table; id: string; urls: string[] }[] = [];
        for (const table of TABLES) {
            const refs = await ctx.runQuery(internal.migrateImages.findRefs, { table, host });
            for (const ref of refs) found.push({ table, ...ref });
        }
        const uniqueUrls = [...new Set(found.flatMap((f) => f.urls))];
        const perTable: Record<string, number> = {};
        for (const f of found) perTable[f.table] = (perTable[f.table] ?? 0) + 1;

        if (args.dryRun) {
            return { dryRun: true, documents: found.length, perTable, files: uniqueUrls.length };
        }

        const mapping: Record<string, string> = {};
        const failed: { url: string; error: string }[] = [];
        for (const url of uniqueUrls) {
            try {
                const response = await fetch(url);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const blob = await response.blob();
                const storageId: Id<"_storage"> = await ctx.storage.store(blob);
                const newUrl = await ctx.storage.getUrl(storageId);
                if (!newUrl) throw new Error("no URL for stored file");
                mapping[url] = newUrl;
            } catch (e) {
                failed.push({ url, error: e instanceof Error ? e.message : String(e) });
            }
        }

        let rewritten = 0;
        for (const f of found) {
            const pairs = f.urls.filter((url) => mapping[url]).map((url) => ({ from: url, to: mapping[url] }));
            if (pairs.length === 0) continue;
            const changed = await ctx.runMutation(internal.migrateImages.rewriteDoc, {
                table: f.table,
                id: f.id,
                pairs,
            });
            if (changed) rewritten++;
        }

        return {
            dryRun: false,
            documents: found.length,
            perTable,
            files: uniqueUrls.length,
            copied: Object.keys(mapping).length,
            rewritten,
            failed,
        };
    },
});
