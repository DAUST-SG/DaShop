import { action } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { ConvexError } from "convex/values";
import { checkoutArgs } from "./orders";
import { createNabooPayTransaction } from "./naboopay";

declare const process: { env: Record<string, string | undefined> };

const SITE_URL = process.env.SITE_URL || "https://shop.daustgov.com";

// The only way a customer places an order. The server prices the cart, creates the
// order, creates the NabooPay transaction for exactly that total, and links the two.
// The browser never supplies a price, a total or a payment id.
export const placeOrder = action({
  args: checkoutArgs,
  handler: async (ctx, args): Promise<{ orderId: string; checkoutUrl?: string; invoiced?: boolean }> => {
    // Goes through checkCode so wrong guesses count toward its rate limit (a throw inside
    // createOrder would roll the count back).
    if (args.invoiceCode) {
      const check = await ctx.runMutation(api.invoices.checkCode, { code: args.invoiceCode });
      if ("error" in check) throw new ConvexError(check.error);
    }

    const order = await ctx.runMutation(internal.orders.createOrder, args);

    if (order.invoiced) return { orderId: order.orderId, invoiced: true };

    let transaction;
    try {
      transaction = await createNabooPayTransaction({
        customer: order.customer,
        lines: order.paymentLines,
        successUrl: `${SITE_URL}/order/success/${order.orderId}`,
        errorUrl: `${SITE_URL}/checkout?error=payment_failed`,
      });
    } catch (err) {
      await ctx.runMutation(internal.orders.markOrderFailed, { orderId: order.orderId });
      throw err;
    }

    if (!transaction?.checkout_url || !transaction?.order_id) {
      await ctx.runMutation(internal.orders.markOrderFailed, { orderId: order.orderId });
      throw new Error("Failed to get checkout URL from NabooPay");
    }

    await ctx.runMutation(internal.orders.setNabooPayDetails, {
      orderId: order.orderId,
      naboopayOrderId: String(transaction.order_id),
      naboopayCheckoutUrl: String(transaction.checkout_url),
    });

    return { orderId: order.orderId, checkoutUrl: String(transaction.checkout_url) };
  },
});
