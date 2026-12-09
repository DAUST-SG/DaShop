import { query, mutation, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v, ConvexError, type Infer } from "convex/values";
import { verifyManagerToken, logAudit, requirePermission, verifyAnyPermission } from "./auth";
import { getSessionUser } from "./customerSessions";
import { findOpenInvoiceByCode, issueInvoice } from "./invoices";
import {
  REFERRAL_PERCENT,
  assertValidQty,
  computeTotals,
  deliveryFeeFor,
  logoFeePerUnit,
  normalizePhone,
  unitPrice,
} from "./pricing";

// ponytail: in-memory rate limit, resets on deploy. DB-backed if spam becomes a real problem.
const orderRateLimit = new Map<string, { count: number; resetAt: number }>();
function checkOrderRateLimit(phone: string): { allowed: boolean } {
  const now = Date.now();
  const entry = orderRateLimit.get(phone);
  if (!entry || now > entry.resetAt) {
    orderRateLimit.set(phone, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return { allowed: true };
  }
  if (entry.count >= 10) return { allowed: false };
  entry.count++;
  return { allowed: true };
}

export function generateOrderId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  const random = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `ORD-${Date.now().toString(36).toUpperCase()}-${random}`;
}

export const list = query({
  args: { adminToken: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.adminToken, "orders", "dashboard");
    return await ctx.db.query("orders").order("desc").collect();
  },
});

// Sidebar badge. Returns 0 rather than failing for admins without order access.
export const pendingCount = query({
  args: { adminToken: v.string() },
  handler: async (ctx, args) => {
    if (!(await verifyAnyPermission(ctx, args.adminToken, ["orders"]))) return 0;
    const [verification, payment] = await Promise.all([
      ctx.db.query("orders").withIndex("by_status", (q) => q.eq("status", "Pending Verification")).collect(),
      ctx.db.query("orders").withIndex("by_status", (q) => q.eq("status", "Pending Payment")).collect(),
    ]);
    return verification.length + payment.length;
  },
});

export const getById = query({
  args: { id: v.id("orders"), adminToken: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.adminToken, "orders");
    return await ctx.db.get(args.id);
  },
});

// What the browser may say about a cart line. Prices and names are never taken
// from here: createOrder looks them up.
export const checkoutItemValidator = v.object({
  productId: v.string(),
  qty: v.number(),
  isProductSet: v.optional(v.boolean()),
  hoodieType: v.optional(v.string()),
  isCropTop: v.optional(v.boolean()),
  color: v.optional(v.string()),
  size: v.optional(v.string()),
  frontLogo: v.optional(v.string()),
  backLogo: v.optional(v.string()),
  sideLogo: v.optional(v.string()),
  setProducts: v.optional(v.array(v.object({
    productName: v.string(),
    quantity: v.number(),
    color: v.optional(v.string()),
    size: v.optional(v.string()),
    frontLogo: v.optional(v.string()),
    backLogo: v.optional(v.string()),
    sideLogo: v.optional(v.string()),
  }))),
});

// Prices cart lines from the database: names and unit prices never come from the
// browser. Shared by checkout and by admins adding items to an invoice.
export async function priceCheckoutItems(ctx: any, items: Infer<typeof checkoutItemValidator>[]) {
  return await Promise.all(items.map(async (item) => {
    assertValidQty(item.qty);
    const variant = {
      ...(item.hoodieType ? { hoodieType: item.hoodieType } : {}),
      ...(item.isCropTop ? { isCropTop: true } : {}),
      ...(item.color ? { color: item.color } : {}),
      ...(item.size ? { size: item.size } : {}),
      ...(item.frontLogo ? { frontLogo: item.frontLogo } : {}),
      ...(item.backLogo ? { backLogo: item.backLogo } : {}),
      ...(item.sideLogo ? { sideLogo: item.sideLogo } : {}),
    };

    if (item.isProductSet) {
      const setId = ctx.db.normalizeId("productSets", item.productId);
      const set = setId ? await ctx.db.get(setId) : null;
      if (!set || set.isActive === false) {
        throw new ConvexError("A bundle in your cart is no longer available. Please remove it and try again.");
      }
      return {
        stored: {
          productId: setId as string,
          name: set.name,
          qty: item.qty,
          price: set.specialPrice,
          isProductSet: true,
          productSetName: set.name,
          ...(item.setProducts ? { setProducts: item.setProducts.slice(0, 20) } : {}),
        },
        logoFeePerUnit: 0,
      };
    }

    const productId = ctx.db.normalizeId("products", item.productId);
    const product = productId ? await ctx.db.get(productId) : null;
    if (!product || product.isActive === false) {
      throw new ConvexError("A product in your cart is no longer available. Please remove it and try again.");
    }
    if (product.stock === 0) {
      throw new ConvexError(`${product.name} is out of stock.`);
    }
    return {
      stored: {
        productId: productId as string,
        name: product.name,
        qty: item.qty,
        price: unitPrice(product),
        ...variant,
      },
      logoFeePerUnit: logoFeePerUnit(item),
    };
  }));
}

export const checkoutArgs = {
  customer: v.object({
    name: v.string(),
    phone: v.string(),
    location: v.string(),
  }),
  items: v.array(checkoutItemValidator),
  sessionToken: v.optional(v.string()),
  referralCode: v.optional(v.string()),
  couponApplied: v.optional(v.boolean()),
  invoiceCode: v.optional(v.string()),
};

// Creates a "Pending Payment" order with every amount computed on the server, and
// returns the payment lines to charge. Only checkout.placeOrder calls it.
export const createOrder = internalMutation({
  args: checkoutArgs,
  handler: async (ctx, args) => {
    const name = args.customer.name.trim();
    if (name.length < 2 || name.length > 100) {
      throw new ConvexError("Please enter your full name.");
    }
    const phone = normalizePhone(args.customer.phone);
    const location = args.customer.location;
    const deliveryFee = deliveryFeeFor(location);

    if (!checkOrderRateLimit(phone).allowed) {
      throw new ConvexError("Too many orders. Please wait a few minutes before trying again.");
    }
    if (args.items.length === 0 || args.items.length > 50) {
      throw new ConvexError("Your cart is empty or too large.");
    }
    if (args.invoiceCode && (args.referralCode || args.couponApplied)) {
      throw new ConvexError("Referral codes and coupons can't be used on a group order.");
    }
    if (args.referralCode && args.couponApplied) {
      throw new ConvexError("Cannot use both a referral code and a coupon on the same order.");
    }

    const priced = await priceCheckoutItems(ctx, args.items);

    // Group order: resolve the open invoice and enforce its item limit.
    const groupInvoice = args.invoiceCode ? await findOpenInvoiceByCode(ctx, args.invoiceCode, Date.now()) : null;
    const cartQty = priced.reduce((sum, p) => sum + p.stored.qty, 0);
    let linkedQty = 0;
    if (groupInvoice) {
      const linked = await ctx.db.query("orders").withIndex("by_invoice", (q) => q.eq("invoiceId", groupInvoice._id)).collect();
      linkedQty = linked.reduce((sum, o) => sum + o.items.reduce((s2, i) => s2 + i.qty, 0), 0);
      if (groupInvoice.maxItems !== undefined && linkedQty + cartQty > groupInvoice.maxItems) {
        throw new ConvexError("This group order is full.");
      }
    }

    // Buyer, referral and coupon checks. The buyer comes from the login session.
    let buyer = null;
    if (args.sessionToken) {
      buyer = await getSessionUser(ctx, args.sessionToken);
      if (!buyer) throw new ConvexError("Your login has expired. Please log in again.");
    }

    let referralCode: string | undefined;
    let referralPercent = 0;
    if (args.referralCode) {
      if (!buyer) throw new ConvexError("Please log in to use a referral code.");
      referralCode = args.referralCode.trim().toUpperCase();
      const referrer = await ctx.db
        .query("users")
        .withIndex("by_referral_code", (q) => q.eq("referral_code", referralCode!))
        .first();
      if (!referrer) throw new ConvexError("Invalid referral code.");
      if (referrer._id === buyer._id) throw new ConvexError("You cannot use your own referral code.");
      const previousUse = await ctx.db
        .query("orders")
        .filter((q) =>
          q.and(
            q.eq(q.field("buyerUserId"), buyer!._id as string),
            q.eq(q.field("referralCode"), referralCode!),
            q.eq(q.field("referralTracked"), true)
          )
        )
        .first();
      if (previousUse) throw new ConvexError("You've already used this referral code on a previous order.");
      referralPercent = REFERRAL_PERCENT;
    }

    let couponPercent = 0;
    if (args.couponApplied) {
      if (!buyer || buyer.coupon_percent <= 0 || buyer.coupon_used) {
        throw new ConvexError("No active coupon available.");
      }
      couponPercent = buyer.coupon_percent;
    }

    const totals = computeTotals(
      priced.map((p) => ({ name: p.stored.name, price: p.stored.price, qty: p.stored.qty, logoFeePerUnit: p.logoFeePerUnit })),
      deliveryFee,
      referralPercent,
      couponPercent,
    );
    if (totals.total <= 0) {
      throw new ConvexError("Order total must be greater than zero.");
    }

    const orderId = generateOrderId();
    const now = Date.now();
    if (groupInvoice) {
      await ctx.db.insert("orders", {
        orderId,
        customer: { name, phone, location },
        items: priced.map((p) => p.stored),
        subtotal: totals.subtotal,
        logoFees: totals.logoFees,
        deliveryFee: totals.deliveryFee,
        total: totals.total,
        paymentMethod: "invoice",
        status: "Invoiced",
        statusHistory: [{ status: "Invoiced", timestamp: now }],
        createdAt: now,
        referralTracked: false,
        invoiceId: groupInvoice._id,
        invoiceSource: "code",
        ...(buyer ? { buyerUserId: buyer._id as string } : {}),
      });
      if (groupInvoice.maxItems !== undefined && linkedQty + cartQty === groupInvoice.maxItems) {
        await issueInvoice(ctx, groupInvoice, now);
      }
      return { orderId, invoiced: true as const, customer: { name, phone }, total: totals.total, paymentLines: [] as { name: string; price: number; qty: number }[] };
    }
    await ctx.db.insert("orders", {
      orderId,
      customer: { name, phone, location },
      items: priced.map((p) => p.stored),
      subtotal: totals.subtotal,
      logoFees: totals.logoFees,
      deliveryFee: totals.deliveryFee,
      total: totals.total,
      paymentMethod: "naboopay",
      status: "Pending Payment",
      statusHistory: [{ status: "Pending Payment", timestamp: now }],
      createdAt: now,
      referralTracked: false,
      ...(buyer ? { buyerUserId: buyer._id as string } : {}),
      ...(referralCode ? { referralCode, referralDiscount: totals.referralDiscount } : {}),
      ...(args.couponApplied ? { couponApplied: true, couponDiscount: totals.couponDiscount } : {}),
    });

    // The exact lines NabooPay will charge. They sum to totals.total.
    const paymentLines = [
      ...priced.map((p) => ({ name: p.stored.name, price: p.stored.price, qty: p.stored.qty })),
      ...(totals.logoFees > 0 ? [{ name: "Additional Logo Fees", price: totals.logoFees, qty: 1 }] : []),
      ...(totals.deliveryFee > 0 ? [{ name: "Delivery", price: totals.deliveryFee, qty: 1 }] : []),
      ...(totals.referralDiscount > 0 ? [{ name: `Referral Discount (-${referralPercent}%)`, price: -totals.referralDiscount, qty: 1 }] : []),
      ...(totals.couponDiscount > 0 ? [{ name: `Coupon Discount (-${couponPercent}%)`, price: -totals.couponDiscount, qty: 1 }] : []),
    ];

    return { orderId, invoiced: false as const, customer: { name, phone }, total: totals.total, paymentLines };
  },
});

export const setNabooPayDetails = internalMutation({
  args: {
    orderId: v.string(),
    naboopayOrderId: v.string(),
    naboopayCheckoutUrl: v.string(),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db
      .query("orders")
      .withIndex("by_orderId", (q) => q.eq("orderId", args.orderId))
      .first();
    if (!order) throw new Error("Order not found");
    if (order.naboopayOrderId) throw new Error("Order already linked to a payment");
    await ctx.db.patch(order._id, {
      naboopayOrderId: args.naboopayOrderId,
      naboopayCheckoutUrl: args.naboopayCheckoutUrl,
    });
  },
});

export const markOrderFailed = internalMutation({
  args: { orderId: v.string() },
  handler: async (ctx, args) => {
    const order = await ctx.db
      .query("orders")
      .withIndex("by_orderId", (q) => q.eq("orderId", args.orderId))
      .first();
    if (!order) return;
    if (order.status !== "Pending Payment") return;
    if (order.naboopayOrderId) return;
    await ctx.db.patch(order._id, {
      status: "Failed",
      statusHistory: [
        ...(order.statusHistory ?? []),
        { status: "Failed", timestamp: Date.now() },
      ],
    });
  },
});

// Referral / coupon side effects of an order becoming Paid. Runs once per order.
export async function runPostPaymentHooks(ctx: any, order: any): Promise<void> {
  if (order.referralTracked) return;
  await ctx.db.patch(order._id, { referralTracked: true });
  if (order.referralCode) {
    await ctx.runMutation(internal.referrals.trackReferral, {
      referralCode: order.referralCode,
      buyerUserId: order.buyerUserId,
    });
  }
  if (order.couponApplied && order.buyerUserId) {
    const buyerIdAsId = order.buyerUserId as any;
    await ctx.runMutation(internal.referrals.redeemCoupon, {
      userId: buyerIdAsId,
    });
  }
}

const PAID_INVOICE_STATUSES = ["Paid", "Processing", "Shipped", "Delivered"];

// Throws if the order belongs to an invoice that does not allow this change.
export async function assertInvoiceAllows(
  ctx: any,
  order: any,
  change: "status" | "gift" | "delete" | "items",
  newStatus?: string,
): Promise<void> {
  if (!order?.invoiceId) return;
  const invoice = await ctx.db.get(order.invoiceId);
  if (!invoice) return;
  const paid = invoice.status === "paid";
  if (change === "gift" || change === "delete") {
    throw new ConvexError(`Order ${order.orderId} belongs to invoice ${invoice.number}; remove it from the invoice first.`);
  }
  if (change === "items") {
    if (paid) throw new ConvexError(`Order ${order.orderId} belongs to a paid invoice and can no longer be edited.`);
    return;
  }
  if (!paid) {
    throw new ConvexError(`This order belongs to invoice ${invoice.number}; change it from the invoice.`);
  }
  if (!newStatus || !PAID_INVOICE_STATUSES.includes(newStatus)) {
    throw new ConvexError(`Order ${order.orderId} belongs to paid invoice ${invoice.number}; it can only be moved to Paid, Processing, Shipped or Delivered.`);
  }
}

export const updateByNabooPayId = internalMutation({
  args: {
    naboopayOrderId: v.string(),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const order = await ctx.db
      .query("orders")
      .withIndex("by_naboopayOrderId", (q) => q.eq("naboopayOrderId", args.naboopayOrderId))
      .first();
    if (!order) {
      return;
    }
    if (order.status === "Expired" || order.status === "Failed") {
      await ctx.db.insert("auditLogs", {
        action: "webhook.payment_after_" + order.status.toLowerCase(),
        actor: "system",
        target: order.orderId,
        details: `NabooPay status "${args.status}" received for ${order.status} order`,
        timestamp: Date.now(),
      });
      return;
    }
    const paidStatus = args.status === "paid" || args.status === "paid_and_blocked";
    if (order.invoiceId) {
      const invoice = await ctx.db.get(order.invoiceId);
      if (!paidStatus) return;
      if (invoice?.status === "paid") {
        await ctx.db.insert("auditLogs", {
          action: "invoice.paid_twice",
          actor: "system",
          target: order.orderId,
          details: `Order ${order.orderId} was paid on NabooPay but invoice ${invoice.number} is already paid — refund the member`,
          timestamp: Date.now(),
        });
        return;
      }
      await ctx.db.patch(order._id, {
        invoiceId: undefined,
        invoiceSource: undefined,
        preInvoiceStatus: undefined,
        status: "Paid",
        statusHistory: [...(order.statusHistory ?? []), { status: "Paid", timestamp: Date.now() }],
      });
      await runPostPaymentHooks(ctx, order);
      await ctx.db.insert("auditLogs", {
        action: "invoice.order_paid_directly",
        actor: "system",
        target: order.orderId,
        details: `Order ${order.orderId} was paid directly on NabooPay and removed from invoice ${invoice?.number ?? ""}`.trim(),
        timestamp: Date.now(),
      });
      return;
    }
    let status = "Pending Payment";
    if (args.status === "paid" || args.status === "paid_and_blocked") {
      status = "Paid";
    } else if (args.status === "cancelled") {
      status = "Cancelled";
    }
    const history = order.statusHistory ?? [];
    await ctx.db.patch(order._id, {
      status,
      statusHistory: [...history, { status, timestamp: Date.now() }],
    });

    if (status === "Paid") await runPostPaymentHooks(ctx, order);
  },
});

const INVOICED_ONLY_MESSAGE = "Orders become Invoiced only by joining an invoice.";

export const updateStatus = mutation({
  args: {
    id: v.id("orders"),
    status: v.string(),
    adminToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.adminToken, "orders");
    if (args.status === "Invoiced") throw new ConvexError(INVOICED_ONLY_MESSAGE);
    const order = await ctx.db.get(args.id);
    await assertInvoiceAllows(ctx, order, "status", args.status);
    const history = order?.statusHistory ?? [];
    await ctx.db.patch(args.id, {
      status: args.status,
      statusHistory: [...history, { status: args.status, timestamp: Date.now() }],
    });
    await logAudit(ctx, args.adminToken, "order.status", order?.orderId ?? args.id, `${order?.status} → ${args.status}`);
  },
});

export const bulkUpdateStatus = mutation({
  args: {
    ids: v.array(v.id("orders")),
    status: v.string(),
    adminToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.adminToken, "orders");
    if (args.status === "Invoiced") throw new ConvexError(INVOICED_ONLY_MESSAGE);
    const now = Date.now();
    for (const id of args.ids) {
      await assertInvoiceAllows(ctx, await ctx.db.get(id), "status", args.status);
    }
    await Promise.all(args.ids.map(async (id) => {
      const order = await ctx.db.get(id);
      const history = order?.statusHistory ?? [];
      await ctx.db.patch(id, {
        status: args.status,
        statusHistory: [...history, { status: args.status, timestamp: now }],
      });
    }));
    await logAudit(ctx, args.adminToken, "order.bulk_status", `${args.ids.length} orders`, `→ ${args.status}`);
  },
});

export const toggleGift = mutation({
  args: {
    id: v.id("orders"),
    isGift: v.boolean(),
    adminToken: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.adminToken, "orders");
    const order = await ctx.db.get(args.id);
    await assertInvoiceAllows(ctx, order, "gift");
    await ctx.db.patch(args.id, { isGift: args.isGift });
    await logAudit(ctx, args.adminToken, args.isGift ? "order.mark_gift" : "order.unmark_gift", order?.orderId ?? args.id);
  },
});

export const updateOrderItems = mutation({
  args: {
    id: v.id("orders"),
    adminToken: v.string(),
    items: v.array(v.object({
      productId: v.optional(v.string()),
      name: v.string(),
      qty: v.number(),
      price: v.number(),
      hoodieType: v.optional(v.string()),
      isCropTop: v.optional(v.boolean()),
      color: v.optional(v.string()),
      size: v.optional(v.string()),
      frontLogo: v.optional(v.string()),
      backLogo: v.optional(v.string()),
      sideLogo: v.optional(v.string()),
      isProductSet: v.optional(v.boolean()),
      productSetName: v.optional(v.string()),
      setProducts: v.optional(v.array(v.object({
        productName: v.string(),
        quantity: v.number(),
        color: v.optional(v.string()),
        size: v.optional(v.string()),
        frontLogo: v.optional(v.string()),
        backLogo: v.optional(v.string()),
        sideLogo: v.optional(v.string()),
      }))),
    })),
  },
  handler: async (ctx, args) => {
    const isAuthorized = await verifyManagerToken(ctx, args.adminToken);
    if (!isAuthorized) {
      throw new Error("Unauthorized - Manager access required");
    }
    const order = await ctx.db.get(args.id);
    if (!order) throw new Error("Order not found");
    await assertInvoiceAllows(ctx, order, "items");
    const newSubtotal = args.items.reduce((sum, it) => sum + it.price * it.qty, 0);
    const newLogoFees = args.items.reduce((sum, it) => sum + logoFeePerUnit(it) * it.qty, 0);
    const discount = (order.referralDiscount || 0) + (order.couponDiscount || 0);
    const newTotal = newSubtotal + newLogoFees + (order.deliveryFee || 0) - discount;
    await ctx.db.patch(args.id, {
      items: args.items,
      subtotal: newSubtotal,
      logoFees: newLogoFees,
      total: newTotal,
    });
    await logAudit(ctx, args.adminToken, "order.edit_items", order.orderId, `${args.items.length} items, new total ${newTotal}`);
  },
});

export const deleteOrder = mutation({
  args: {
    id: v.id("orders"),
    adminToken: v.string(),
  },
  handler: async (ctx, args) => {
    const isAuthorized = await verifyManagerToken(ctx, args.adminToken);
    if (!isAuthorized) {
      throw new Error("Unauthorized - Manager access required");
    }
    const order = await ctx.db.get(args.id);
    await assertInvoiceAllows(ctx, order, "delete");
    await ctx.db.delete(args.id);
    await logAudit(ctx, args.adminToken, "order.delete", order?.orderId ?? args.id);
  },
});

export const clearAllOrders = mutation({
  args: {
    adminToken: v.string(),
  },
  handler: async (ctx, args) => {
    const isAuthorized = await verifyManagerToken(ctx, args.adminToken);
    if (!isAuthorized) {
      throw new Error("Unauthorized - Manager access required");
    }
    const all = await ctx.db.query("orders").collect();
    const orders = all.filter((order) => !order.invoiceId);
    const kept = all.length - orders.length;
    await Promise.all(orders.map((order) => ctx.db.delete(order._id)));
    await logAudit(ctx, args.adminToken, "order.clear_all", `${orders.length} orders`, `Cleared all orders${kept ? `, ${kept} linked orders kept` : ""}`);
  },
});

export const getByOrderIdPublic = query({
  args: { orderId: v.string() },
  handler: async (ctx, args) => {
    const order = await ctx.db
      .query("orders")
      .withIndex("by_orderId", (q) => q.eq("orderId", args.orderId))
      .first();
    if (!order) return null;
    const invoice = order.invoiceId ? await ctx.db.get(order.invoiceId) : null;
    return {
      orderId: order.orderId,
      status: order.status,
      total: order.total,
      createdAt: order.createdAt,
      groupOrder: invoice ? { entityName: invoice.entity.name } : null,
    };
  },
});

export const expireStaleOrders = internalMutation({
  args: {},
  handler: async (ctx) => {
    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    const pendingOrders = await ctx.db
      .query("orders")
      .filter((q) =>
        q.and(
          q.eq(q.field("status"), "Pending Payment"),
          q.lt(q.field("createdAt"), oneHourAgo)
        )
      )
      .collect();
    for (const order of pendingOrders) {
      await ctx.db.patch(order._id, {
        status: "Expired",
        statusHistory: [
          ...(order.statusHistory ?? []),
          { status: "Expired", timestamp: Date.now() },
        ],
      });
    }
    return { expired: pendingOrders.length };
  },
});
