import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { verifyManagerToken, logAudit, requirePermission, CONTENT_PERMISSIONS } from "./auth";

// Buying (cost) prices are private: public queries never return them. Admin screens
// read them through buyingPrices below.
function withoutCost<T extends { buyingPrice?: unknown }>(product: T): Omit<T, "buyingPrice"> {
    const { buyingPrice: _cost, ...rest } = product;
    return rest;
}

declare const process: { env: Record<string, string | undefined> };

async function resolveLogoImages(ctx: any, logoImages: any): Promise<any> {
    if (!logoImages || typeof logoImages !== "object") return logoImages;
    const resolved: any = {};
    for (const [logoKey, colorMap] of Object.entries(logoImages)) {
        resolved[logoKey] = {};
        if (colorMap && typeof colorMap === "object") {
            for (const [colorName, images] of Object.entries(colorMap as any)) {
                if (Array.isArray(images)) {
                    resolved[logoKey][colorName] = await Promise.all(
                        images.map(async (img: string) => {
                            if (typeof img === "string" && img.startsWith("kg")) {
                                return (await ctx.storage.getUrl(img)) || img;
                            }
                            return img;
                        })
                    );
                }
            }
        }
    }
    return resolved;
}

export const list = query({
    args: {},
    handler: async (ctx) => {
        const products = await ctx.db.query("products").collect();
        return await Promise.all(products.map(async (product) => {
            let imageUrl = product.image;
            if (imageUrl && imageUrl.startsWith("kg")) {
                imageUrl = await ctx.storage.getUrl(imageUrl) || product.image;
            }
            let logos = product.logos;
            if (logos && logos.length > 0) {
                logos = await Promise.all(logos.map(async (logo) => {
                    if (logo.image && logo.image.startsWith("kg")) {
                        const logoUrl = await ctx.storage.getUrl(logo.image);
                        return { ...logo, image: logoUrl || logo.image };
                    }
                    return logo;
                }));
            }
            const logoImages = await resolveLogoImages(ctx, product.logoImages);
            let logoCombinations = product.logoCombinations;
            if (logoCombinations) {
                logoCombinations = await Promise.all(logoCombinations.map(async (combo: any) => {
                    if (combo.image && combo.image.startsWith("kg")) {
                        const url = await ctx.storage.getUrl(combo.image);
                        return { ...combo, image: url || combo.image };
                    }
                    return combo;
                }));
            }
            return {
                ...withoutCost(product),
                image: imageUrl,
                logos,
                logoImages,
                logoImagesRaw: product.logoImages ?? null,
                logoCombinations: logoCombinations ?? [],
                logoCombinationsRaw: product.logoCombinations ?? [],
            };
        }));
    },
});

export const getById = query({
    args: { id: v.id("products") },
    handler: async (ctx, args) => {
        const product = await ctx.db.get(args.id);
        if (!product || product.isActive === false) return null;
        let imageUrl = product.image;
        if (imageUrl && imageUrl.startsWith("kg")) {
            imageUrl = await ctx.storage.getUrl(imageUrl) || product.image;
        }
        let logos = product.logos;
        if (logos && logos.length > 0) {
            logos = await Promise.all(logos.map(async (logo) => {
                if (logo.image && logo.image.startsWith("kg")) {
                    const logoUrl = await ctx.storage.getUrl(logo.image);
                    return { ...logo, image: logoUrl || logo.image };
                }
                return logo;
            }));
        }
        const logoImages = await resolveLogoImages(ctx, product.logoImages);
        let logoCombinations = product.logoCombinations;
        if (logoCombinations) {
            logoCombinations = await Promise.all(logoCombinations.map(async (combo: any) => {
                if (combo.image && combo.image.startsWith("kg")) {
                    const url = await ctx.storage.getUrl(combo.image);
                    return { ...combo, image: url || combo.image };
                }
                return combo;
            }));
        }
        return {
            ...withoutCost(product),
            image: imageUrl,
            logos,
            logoImages,
            logoImagesRaw: product.logoImages ?? null,
            logoCombinations: logoCombinations ?? [],
            logoCombinationsRaw: product.logoCombinations ?? [],
        };
    },
});

export const listProductSets = query({
    args: {},
    handler: async (ctx) => {
        const productSets = await ctx.db.query("productSets").collect();
        const results = await Promise.all(productSets.map(async (set) => {
            let imageUrl = set.image;
            if (imageUrl && imageUrl.startsWith("kg")) {
                imageUrl = await ctx.storage.getUrl(imageUrl) || set.image;
            }
            // Resolve product details for each item in the set
            const resolvedProducts = await Promise.all(
                set.products.map(async (item) => {
                    const product = await ctx.db.get(item.productId);
                    if (!product || product.isActive === false) return null;
                    let productImage = product.image;
                    if (productImage && productImage.startsWith("kg")) {
                        productImage = await ctx.storage.getUrl(productImage) || product.image;
                    }
                    // Resolve logo images
                    let logos = product.logos;
                    if (logos && logos.length > 0) {
                        logos = await Promise.all(logos.map(async (logo) => {
                            if (logo.image && logo.image.startsWith("kg")) {
                                const logoUrl = await ctx.storage.getUrl(logo.image);
                                return { ...logo, image: logoUrl || logo.image };
                            }
                            return logo;
                        }));
                    }

                    const effectivePrice = (product.salePrice != null && product.salePrice < product.price) ? product.salePrice : product.price;
                    return {
                        ...item,
                        productName: product.name,
                        productImage,
                        productPrice: product.price,
                        productEffectivePrice: effectivePrice,
                        colors: product.colors || [],
                        sizes: product.sizes || [],
                        logos: logos || [],
                    };
                })
            );
            // If any product in the set is inactive/missing, exclude the entire set
            if (resolvedProducts.some(p => p === null)) return null;
            const validProducts = resolvedProducts.filter(p => p !== null);
            const originalPrice = validProducts.reduce(
                (sum, item) => sum + (item?.productEffectivePrice || item?.productPrice || 0) * (item?.quantity || 1),
                0
            );
            return {
                ...set,
                image: imageUrl,
                products: validProducts,
                originalPrice,
                savings: originalPrice - set.specialPrice,
            };
        }));
        return results.filter(s => s !== null);
    },
});

export const getProductSetById = query({
    args: { id: v.id("productSets") },
    handler: async (ctx, args) => {
        const productSet = await ctx.db.get(args.id);
        if (!productSet) return null;
        let imageUrl = productSet.image;
        if (imageUrl && imageUrl.startsWith("kg")) {
            imageUrl = await ctx.storage.getUrl(imageUrl) || productSet.image;
        }
        const resolvedProducts = await Promise.all(
            productSet.products.map(async (item) => {
                const product = await ctx.db.get(item.productId);
                if (!product || product.isActive === false) return null;
                let productImage = product.image;
                if (productImage && productImage.startsWith("kg")) {
                    productImage = await ctx.storage.getUrl(productImage) || product.image;
                }
                // Resolve logo images
                let logos = product.logos;
                if (logos && logos.length > 0) {
                    logos = await Promise.all(logos.map(async (logo) => {
                        if (logo.image && logo.image.startsWith("kg")) {
                            const logoUrl = await ctx.storage.getUrl(logo.image);
                            return { ...logo, image: logoUrl || logo.image };
                        }
                        return logo;
                    }));
                }
                const effectivePrice = (product.salePrice != null && product.salePrice < product.price) ? product.salePrice : product.price;
                return {
                    ...item,
                    productName: product.name,
                    productImage,
                    productPrice: product.price,
                    productEffectivePrice: effectivePrice,
                    colors: product.colors || [],
                    sizes: product.sizes || [],
                    logos: logos || [],
                };
            })
        );
        if (resolvedProducts.some(p => p === null)) return null;
        const validProducts = resolvedProducts.filter(p => p !== null);
        const originalPrice = validProducts.reduce(
            (sum, item) => sum + (item?.productEffectivePrice || item?.productPrice || 0) * (item?.quantity || 1),
            0
        );
        return {
            ...productSet,
            image: imageUrl,
            products: validProducts,
            originalPrice,
            savings: originalPrice - productSet.specialPrice,
        };
    },
});

// Admin-only: product id -> buying price, for products that have one.
export const buyingPrices = query({
    args: { adminToken: v.string() },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "products", "product_sets", "dashboard", "orders");
        const products = await ctx.db.query("products").collect();
        const prices: Record<string, number> = {};
        for (const p of products) {
            if (p.buyingPrice != null) prices[p._id] = p.buyingPrice;
        }
        return prices;
    },
});

export const addProduct = mutation({
    args: {
        name: v.string(),
        category: v.string(),
        price: v.number(),
        rating: v.number(),
        badge: v.optional(v.string()),
        image: v.string(),
        images: v.optional(v.array(v.string())),
        colors: v.optional(v.array(v.object({
            name: v.string(),
            hex: v.string(),
        }))),
        sizes: v.optional(v.array(v.string())),
        logos: v.optional(v.array(v.object({
            id: v.string(),
            name: v.string(),
            image: v.optional(v.string()),
            description: v.optional(v.string()),
            positions: v.optional(v.array(v.string())),
        }))),
        logoImages: v.optional(v.any()),
        description: v.optional(v.string()),
        collection: v.optional(v.string()),
        stock: v.optional(v.number()),
        type: v.optional(v.string()),
        shippingTimeline: v.optional(v.string()),
        hoodieTypes: v.optional(v.array(v.string())),
        hasCropTopOption: v.optional(v.boolean()),
        buyingPrice: v.optional(v.number()),
        isActive: v.optional(v.boolean()),
        salePrice: v.optional(v.union(v.number(), v.null())),
        logoCombinations: v.optional(v.array(v.object({
            logoIds: v.array(v.string()),
            image: v.string(),
        }))),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "products");
        const { adminToken, ...productArgs } = args;
        const productId = await ctx.db.insert("products", productArgs);
        await logAudit(ctx, adminToken, "product.create", args.name, `Price: ${args.price}`);
        return productId;
    },
});

export const addProductSet = mutation({
    args: {
        name: v.string(),
        description: v.optional(v.string()),
        products: v.array(v.object({
            productId: v.id("products"),
            quantity: v.number(),
            selectedColor: v.optional(v.union(v.string(), v.null())),
            selectedSize: v.optional(v.union(v.string(), v.null())),
            selectedLogo: v.optional(v.union(v.string(), v.null())),
        })),
        specialPrice: v.number(),
        image: v.optional(v.string()),
        badge: v.optional(v.string()),
        isActive: v.optional(v.boolean()),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "product_sets");
        const { adminToken, ...setArgs } = args;
        const setId = await ctx.db.insert("productSets", setArgs);
        await logAudit(ctx, adminToken, "product_set.create", args.name, `Price: ${args.specialPrice}`);
        return setId;
    },
});

export const updateProduct = mutation({
    args: {
        id: v.id("products"),
        name: v.optional(v.string()),
        category: v.optional(v.string()),
        price: v.optional(v.number()),
        rating: v.optional(v.number()),
        badge: v.optional(v.string()),
        image: v.optional(v.string()),
        images: v.optional(v.array(v.string())),
        colors: v.optional(v.array(v.object({
            name: v.string(),
            hex: v.string(),
        }))),
        sizes: v.optional(v.array(v.string())),
        logos: v.optional(v.array(v.object({
            id: v.string(),
            name: v.string(),
            image: v.optional(v.string()),
            description: v.optional(v.string()),
            positions: v.optional(v.array(v.string())),
        }))),
        logoImages: v.optional(v.any()),
        description: v.optional(v.string()),
        collection: v.optional(v.string()),
        stock: v.optional(v.number()),
        type: v.optional(v.string()),
        shippingTimeline: v.optional(v.string()),
        hoodieTypes: v.optional(v.array(v.string())),
        hasCropTopOption: v.optional(v.boolean()),
        buyingPrice: v.optional(v.number()),
        isActive: v.optional(v.boolean()),
        salePrice: v.optional(v.union(v.number(), v.null())),
        logoCombinations: v.optional(v.array(v.object({
            logoIds: v.array(v.string()),
            image: v.string(),
        }))),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "products");
        const { id, adminToken, ...fields } = args;
        const product = await ctx.db.get(id);
        await ctx.db.patch(id, fields);
        await logAudit(ctx, adminToken, "product.update", product?.name ?? id, `Fields: ${Object.keys(fields).join(", ")}`);
    },
});

export const toggleActive = mutation({
    args: {
        id: v.id("products"),
        isActive: v.boolean(),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "products");
        const product = await ctx.db.get(args.id);
        await ctx.db.patch(args.id, { isActive: args.isActive });
        await logAudit(ctx, args.adminToken, args.isActive ? "product.activate" : "product.deactivate", product?.name ?? args.id);
    },
});

export const updateProductSet = mutation({
    args: {
        id: v.id("productSets"),
        name: v.optional(v.string()),
        description: v.optional(v.string()),
        products: v.optional(v.array(v.object({
            productId: v.id("products"),
            quantity: v.number(),
            selectedColor: v.optional(v.union(v.string(), v.null())),
            selectedSize: v.optional(v.union(v.string(), v.null())),
            selectedLogo: v.optional(v.union(v.string(), v.null())),
        }))),
        specialPrice: v.optional(v.number()),
        image: v.optional(v.string()),
        badge: v.optional(v.string()),
        isActive: v.optional(v.boolean()),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "product_sets");
        const { id, adminToken, ...fields } = args;
        const set = await ctx.db.get(id);
        await ctx.db.patch(id, fields);
        await logAudit(ctx, adminToken, "product_set.update", set?.name ?? id, `Fields: ${Object.keys(fields).join(", ")}`);
    },
});

export const bulkToggleActive = mutation({
    args: {
        ids: v.array(v.id("products")),
        isActive: v.boolean(),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, "products");
        await Promise.all(args.ids.map(id => ctx.db.patch(id, { isActive: args.isActive })));
        await logAudit(ctx, args.adminToken, args.isActive ? "product.bulk_activate" : "product.bulk_deactivate", `${args.ids.length} products`);
    },
});

export const bulkDeleteProducts = mutation({
    args: {
        ids: v.array(v.id("products")),
        adminToken: v.string(),
    },
    handler: async (ctx, args) => {
        const isAuthorized = await verifyManagerToken(ctx, args.adminToken);
        if (!isAuthorized) throw new Error("Unauthorized - Manager access required");
        await Promise.all(args.ids.map(id => ctx.db.delete(id)));
        await logAudit(ctx, args.adminToken, "product.bulk_delete", `${args.ids.length} products`);
    },
});

export const removeProduct = mutation({
    args: { id: v.id("products"), adminToken: v.string() },
    handler: async (ctx, args) => {
        const isAuthorized = await verifyManagerToken(ctx, args.adminToken);
        if (!isAuthorized) {
            throw new Error("Unauthorized - Manager access required");
        }
        const product = await ctx.db.get(args.id);
        await ctx.db.delete(args.id);
        await logAudit(ctx, args.adminToken, "product.delete", product?.name ?? args.id);
    },
});

export const removeProductSet = mutation({
    args: { id: v.id("productSets"), adminToken: v.string() },
    handler: async (ctx, args) => {
        const isAuthorized = await verifyManagerToken(ctx, args.adminToken);
        if (!isAuthorized) {
            throw new Error("Unauthorized - Manager access required");
        }
        const set = await ctx.db.get(args.id);
        await ctx.db.delete(args.id);
        await logAudit(ctx, args.adminToken, "product_set.delete", set?.name ?? args.id);
    },
});

export const generateUploadUrl = mutation({
    args: { adminToken: v.string() },
    handler: async (ctx, args) => {
        await requirePermission(ctx, args.adminToken, ...CONTENT_PERMISSIONS);
        return await ctx.storage.generateUploadUrl();
    },
});

export const getImageUrl = query({
    args: { storageId: v.string() },
    handler: async (ctx, args) => {
        return await ctx.storage.getUrl(args.storageId);
    },
});
