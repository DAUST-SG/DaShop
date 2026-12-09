import { action, internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

// Convex exposes process.env at runtime.
declare const process: { env: Record<string, string | undefined> };

const NABOOPAY_API_URL = "https://api.naboopay.com/api/v2/transactions";
const NABOOPAY_REFUND_URL = "https://api.naboopay.com/api/v2/refund";

function getToken(): string {
  const token = process.env.NABOOPAY_TOKEN;
  if (!token) {
    throw new Error("NABOOPAY_TOKEN is not set in environment variables");
  }
  return token;
}

async function requireAdmin(ctx: any, adminToken: string, permissions: string[]) {
  const ok = await ctx.runQuery(internal.auth.checkPermission, { token: adminToken, permissions });
  if (!ok) throw new Error("Unauthorized - Invalid or expired session");
}

export interface NabooPayLine {
  name: string;
  price: number;
  qty: number;
}

// Creates a NabooPay transaction. Not a Convex function: only server code
// (checkout.placeOrder) calls it, with prices it computed itself.
export async function createNabooPayTransaction(args: {
  customer: { name: string; phone: string };
  lines: NabooPayLine[];
  successUrl: string;
  errorUrl: string;
}): Promise<{ order_id?: string; checkout_url?: string; [key: string]: unknown }> {
  const token = getToken();

  const nameParts = args.customer.name.trim().split(/\s+/);
  const firstName = nameParts[0] || "Customer";
  const lastName = nameParts.slice(1).join(" ") || "Customer";

  const payload = {
    method_of_payment: ["orange_money", "wave"],
    products: args.lines.map((line) => ({
      name: line.name,
      price: line.price,
      quantity: line.qty,
      description: line.name,
    })),
    success_url: args.successUrl,
    error_url: args.errorUrl,
    fees_customer_side: false,
    is_escrow: false,
    is_merchant: false,
    customer: {
      first_name: firstName,
      last_name: lastName,
      phone: args.customer.phone,
    },
  };

  const response = await fetch(NABOOPAY_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "Authorization": `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let errorDetails = response.statusText;
    try {
      errorDetails = await response.text();
    } catch {
      // Keep statusText as fallback
    }
    // Full details stay in the Convex logs; the customer's phone is left out.
    console.error("NabooPay API Error:", {
      status: response.status,
      details: errorDetails,
      products: payload.products,
    });
    throw new Error(`NabooPay API error (${response.status}): ${response.statusText}`);
  }

  return await response.json();
}

export const getTransaction = action({
  args: { orderId: v.string(), adminToken: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.adminToken, ["orders"]);
    const response = await fetch(`${NABOOPAY_API_URL}/${encodeURIComponent(args.orderId)}`, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "Authorization": `Bearer ${getToken()}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to retrieve transaction: ${response.statusText}`);
    }

    return await response.json();
  },
});

export const refundTransaction = action({
  args: { naboopayOrderId: v.string(), adminToken: v.string() },
  handler: async (ctx, args) => {
    const isManager = await ctx.runQuery(internal.auth.checkManager, { token: args.adminToken });
    if (!isManager) throw new Error("Unauthorized - Manager access required");

    const response = await fetch(`${NABOOPAY_REFUND_URL}/${encodeURIComponent(args.naboopayOrderId)}`, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "Authorization": `Bearer ${getToken()}`,
      },
    });

    if (!response.ok) {
      let message = "NabooPay refund request failed";
      try {
        const body = await response.json();
        message = body?.message || body?.error || body?.detail || message;
      } catch {
        // ignore parse errors
      }
      throw new Error(`Refund failed (${response.status}): ${message}`);
    }

    return await response.json();
  },
});

async function deleteNabooPayTransaction(orderId: string) {
  const response = await fetch(`${NABOOPAY_API_URL}/${encodeURIComponent(orderId)}`, {
    method: "DELETE",
    headers: {
      "Accept": "application/json",
      "Authorization": `Bearer ${getToken()}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to delete transaction: ${response.statusText}`);
  }

  return await response.json();
}

export const deleteTransaction = action({
  args: { orderId: v.string(), adminToken: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.adminToken, ["orders"]);
    return await deleteNabooPayTransaction(args.orderId);
  },
});

// Best effort: used when an order moves onto an invoice so the member can no longer pay it.
export const deleteTransactionInternal = internalAction({
  args: { naboopayOrderId: v.string() },
  handler: async (_ctx, args) => {
    try {
      await deleteNabooPayTransaction(args.naboopayOrderId);
    } catch (err) {
      console.error("Could not delete NabooPay transaction", args.naboopayOrderId, err);
    }
  },
});
