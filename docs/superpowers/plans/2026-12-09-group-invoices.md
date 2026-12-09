# Group Invoices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The admin creates an invoice for an entity (club, department, company). Members attach their own orders to it with a 6-character code at checkout, without paying. The entity then pays one invoice: shown aggregated, downloadable as a PDF and counted in the dashboard.

**Architecture:**
- **Money rules:** a pure module, `convex/invoiceMath.ts`, used by both server and admin UI.
- **Backend:** a new Convex module, `convex/invoices.ts`, owns the invoice lifecycle. `orders.ts` gains an invoice path at checkout and guards on linked orders.
- **Admin UI:** two new pages (list, detail). The PDF is generated in the browser with jsPDF, loaded on demand.

**Tech Stack:** React 19 + Vite, Convex, Tailwind 4, Vitest (+ `convex-test` for server functions), jsPDF + jspdf-autotable.

**Spec:** `docs/superpowers/specs/2026-12-09-group-invoices-design.md`. Read it before starting any task; the plan argues from it.

## Global Constraints

- Branch: `claude/happy-cerf-9zpdva` in DAUST-SG/DaShop. Commits end with the two attribution lines in use on this branch, and never name a model.
- **Money:**
  - All amounts are whole CFA (integers); format with `formatPrice` from `src/utils/format.js`.
  - Round percent adjustments with `Math.round`.
- **Code:** 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L), unique.
- **Invoice number:** `INV-YYYY-NNNN`, sequential per calendar year (UTC), starting at 0001.
- **Statuses:**
  - Invoice statuses: `"open" | "issued" | "paid" | "cancelled"`.
  - New order status: `"Invoiced"`. Group orders get `paymentMethod: "invoice"`.
- **Permissions:**
  - New permission key `invoices`, labelled "Invoices".
  - Viewing invoices needs `invoices` or `orders`; every change needs `invoices`.
  - Cost/profit is only returned to `invoices` holders.
- **Due date:** the default is issue date + 14 days.
- **PDF:**
  - Negative amounts use ASCII `-`; never print the `−` character.
  - Watermark `DRAFT` while open; stamp `PAID` or `CANCELLED` for those states.
  - File name `INV-2026-0001_<entity-slug>.pdf`.
- **Bundle:** jsPDF is loaded only with `import()` from admin code; it must not appear in the storefront chunk.
- **Fulfilment:** linked orders cannot be moved to Processing/Shipped/Delivered until their invoice is `paid` (owner's decision).
- **Audit:** every invoice action writes an audit log via `logAudit` with action names `invoice.create`, `invoice.update`, `invoice.close`, `invoice.reopen`, `invoice.paid`, `invoice.cancel`, `invoice.add_order`, `invoice.remove_order`.
- **Tests:** existing tests keep passing (`npx vitest run`: 94 today); `npm run lint` has 0 errors; `npm run build` succeeds.

## Review Focus

1. **Invoice reached Issued while a member is mid-checkout** (limit hit by someone else, or end date passed). The order must be refused with a clear message, not attached to a closed invoice. Test in Task 4: `rejects a code order when the cart would exceed maxItems`.
2. **Code typed with lowercase, spaces or a dash** ("ab3 k9q", "AB3-K9Q"). It must be accepted. Test in Task 1: `normalizeCode`.
3. **Adding a new permission to `ALL_PERMISSIONS` silently demotes every full admin to "partner"**: role is computed as "holds every permission". Existing full admins must keep manager access. Test in Task 2: the migration grants `invoices` to holders of all 9 old permissions.
4. **Order edited via the existing item editor while linked.** Today `updateOrderItems` drops logo fees from the total, so invoice lines stop summing to the orders total. Task 5 makes it recompute logo fees. `computeInvoice` keeps a reconciliation line for legacy orders. Test in Task 1: `adds an "Other order adjustments" line when orders do not reconcile`.
5. **Mark paid on an invoice with zero orders or a total ≤ 0.** It must be refused. Test in Task 6.

---

## File Structure

| File | Responsibility |
|---|---|
| `convex/invoiceMath.ts` (new) | Pure: code/number formatting, aggregation, adjustments, totals, cost/profit |
| `convex/invoices.ts` (new) | Invoice queries/mutations, code check + rate limit, cron handler |
| `convex/orders.ts` | Checkout invoice path, linked-order guards, webhook edge case, shared post-payment helper |
| `convex/checkout.ts` | Skip NabooPay for invoice orders |
| `convex/naboopay.ts` | `deleteTransactionInternal` internal action |
| `convex/auth.ts` | `invoices` permission, role reporting, migration |
| `convex/settings.ts` | Invoice payment info get/set |
| `convex/schema.ts`, `convex/crons.ts`, `convex/_generated/api.d.ts` | Tables, fields, cron, hand-maintained API types |
| `src/pages/Checkout.jsx`, `src/pages/OrderSuccess.jsx` | Group order code UI and confirmation |
| `src/pages/admin/Invoices.jsx` (new) | List + "New invoice" form + payment info setting |
| `src/pages/admin/InvoiceDetail.jsx` (new) | Detail, adjustments editor, live panel, actions |
| `src/components/admin/invoice/ProfitPanel.jsx` (new) | Live totals/cost/profit/margin |
| `src/components/admin/invoice/AdjustmentsEditor.jsx` (new) | Adjustment rows editor |
| `src/utils/invoicePdf.js` (new) | `downloadInvoicePdf` (lazy jsPDF) + pure `buildInvoicePdfModel` |
| `src/utils/escapeHtml.js` (new) | HTML escaping for the packing slip |
| `src/utils/revenue.js` (new) | `isRevenueOrder` shared by Dashboard |
| `src/pages/admin/Orders.jsx`, `Dashboard.jsx`, `Users.jsx`, `src/App.jsx`, `src/components/admin/AdminLayout.jsx` | Integration |

---

### Task 1: Pure invoice math

**Files:**
- Create: `convex/invoiceMath.ts`
- Test: `src/test/invoiceMath.test.js`

**Interfaces:**
- Produces (all exported from `convex/invoiceMath.ts`):
  - `CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"`; `CODE_LENGTH = 6`
  - `generateInvoiceCode(randomBytes: Uint8Array): string`: uses the first 6 bytes, `CODE_ALPHABET[b % 31]`. It throws if there are fewer than 6 bytes.
  - `normalizeCode(input: string): string`: uppercase, with whitespace and `-` removed.
  - `formatInvoiceNumber(year: number, seq: number): string` → `INV-2026-0001`.
  - `type Adjustment = { id: string; label: string; kind: "discount" | "fee"; mode: "fixed" | "percent"; value: number }`
  - `type InvoiceOrderInput = { total: number; deliveryFee: number; logoFees?: number; referralDiscount?: number; couponDiscount?: number; items: { name: string; qty: number; price: number; isProductSet?: boolean; productSetName?: string }[] }`
  - `computeInvoice(orders: InvoiceOrderInput[], adjustments: Adjustment[])` returns:
    ```
    { lines: { name: string; unitPrice: number; qty: number; amount: number }[];
      itemCount: number; logoFees: number; memberDiscounts: number; deliveryFees: number;
      reconciliation: number; ordersTotal: number; merchandiseBase: number;
      adjustmentLines: { id: string; label: string; amount: number }[];   // discounts negative
      adjustmentsTotal: number; total: number }
    ```
  - `computeCost(costLines: { qty: number; unitCost: number | null }[]): { cost: number; unknownItems: number }`
  - `profitSummary(total: number, c: { cost: number; unknownItems: number }): { profit: number; margin: number | null; complete: boolean }`: margin is `profit / total`, or null when total ≤ 0.

**Algorithm notes (the tests pin the rest):**
- **Aggregation:**
  - Group items by `(isProductSet ? productSetName ?? name : name, price)`, summing `qty`. Sort by amount, descending.
  - `itemCount` = Σ qty.
  - `memberDiscounts` = Σ (referralDiscount + couponDiscount).
- **Reconciliation:**
  - `reconciliation = ordersTotal − (Σ line amounts + logoFees − memberDiscounts + deliveryFees)`, where `ordersTotal` = Σ `total`. It is nonzero only for legacy/edited orders, and is printed as "Other order adjustments".
  - `merchandiseBase = ordersTotal − deliveryFees`.
- **Adjustments:**
  - In list order: `amount = mode === "percent" ? Math.round(merchandiseBase * value / 100) : value`. Discounts are negated.
  - `total = ordersTotal + adjustmentsTotal`.

- [ ] **Step 1: Write the failing tests** in `src/test/invoiceMath.test.js` (import from `../../convex/invoiceMath` like `pricing.test.js`):

```js
const hoodie = (qty, extra = {}) => ({ name: "Hoodie", qty, price: 15000, ...extra });
it("matches the spec's worked example", () => {
  const orders = [
    { total: 300000 + 6500 - 2000, deliveryFee: 0, logoFees: 6500, referralDiscount: 2000, items: [hoodie(20)] },
    { total: 15000, deliveryFee: 0, items: [{ name: "T-shirt", qty: 2, price: 7500 }] },
  ];
  const r = computeInvoice(orders, [
    { id: "a", label: "Bulk discount", kind: "discount", mode: "percent", value: 10 },
    { id: "b", label: "Delivery to Ngor", kind: "fee", mode: "fixed", value: 5000 },
  ]);
  expect(r.lines).toEqual([
    { name: "Hoodie", unitPrice: 15000, qty: 20, amount: 300000 },
    { name: "T-shirt", unitPrice: 7500, qty: 2, amount: 15000 },
  ]);
  expect(r.merchandiseBase).toBe(319500);
  expect(r.adjustmentLines.map((l) => l.amount)).toEqual([-31950, 5000]);
  expect(r.total).toBe(292550);
  expect(r.itemCount).toBe(22);
  expect(r.reconciliation).toBe(0);
});
```

Also add these tests:
- `"merges equal items across orders and keeps different prices apart"`: Hoodie 15000 ×3 + Hoodie 15000 ×2 + Hoodie 12000 ×1 gives two lines (5 and 1).
- `"names product-set lines by productSetName"`.
- `"percent discount excludes order delivery fees"`: one order with total 10500 and deliveryFee 500; a 10% discount gives -1000.
- `"rounds percent adjustments to whole CFA"`: base 10005 at 10% gives -1001 (`Math.round(1000.5)`).
- `"adds an Other order adjustments line when orders do not reconcile"`: an order with total 16000 but a single item of 15000 and no fees gives reconciliation 1000, and the total still equals Σ totals.
- `"lines always sum to total"`: build a random fixture in a loop of 50 and assert `Σ lines + logoFees − memberDiscounts + deliveryFees + reconciliation + adjustmentsTotal === total`.
- `computeCost`: `[{qty:20,unitCost:9000},{qty:2,unitCost:null}]` gives `{cost:180000, unknownItems:2}`.
- `profitSummary(292550, {cost:180000, unknownItems:0})` gives `{profit:112550, margin:112550/292550, complete:true}`. With unknownItems > 0, `complete` is false. With total 0, `margin` is null.
- `generateInvoiceCode(new Uint8Array([0,1,2,3,30,31]))` gives `"ABCD9A"` (indices 0,1,2,3,30,0). Every character must be in `CODE_ALPHABET`, the length is 6, and it throws on 5 bytes.
- `normalizeCode(" ab3-k9q ")` gives `"AB3K9Q"`.
- `formatInvoiceNumber(2026, 1)` gives `"INV-2026-0001"`, and `formatInvoiceNumber(2026, 12345)` gives `"INV-2026-12345"`.

- [ ] **Step 2:** Run `npx vitest run src/test/invoiceMath.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `convex/invoiceMath.ts` per the interfaces above. No Convex imports; it must stay pure.
- [ ] **Step 4:** Run `npx vitest run src/test/invoiceMath.test.js`. Expected: all pass.
- [ ] **Step 5:** Commit `feat(invoices): pure invoice math module`.

---

### Task 2: Schema, permission, role fix, server test harness

**Files:**
- Modify: `convex/schema.ts`, `convex/auth.ts:7-17,128-140,175-188`, `src/pages/admin/Users.jsx` (ALL_PERMISSIONS list), `package.json`, `vitest.config.js`, `convex/_generated/api.d.ts`
- Test: `convex/tests/auth.invoices.test.ts`

**Interfaces:**
- **Schema:**
  - `invoices` table:
    - `number: string`
    - `code: string`
    - `status: string`
    - `entity: { name: string; contactName?: string; phone?: string; email?: string }`
    - `adjustments: Adjustment[]` (validator mirrors the type)
    - `maxItems?: number`, `closesAt?: number`, `dueDate?: number`, `notes?: string`
    - `createdAt: number`, `createdBy: string`
    - `issuedAt?`, `paidAt?`, `cancelledAt?: number`
    - `paidSnapshot?: { ordersTotal: number; adjustmentsTotal: number; total: number }`
    - Indexes: `by_code ["code"]`, `by_status ["status"]`, `by_number ["number"]`.
  - `invoiceCodeAttempts` table: `{ windowStart: number; failures: number }`, a single row.
  - `orders` gains: `invoiceId?: Id<"invoices">`, `invoiceSource?: "code" | "manual"` (string), `preInvoiceStatus?: string`, and index `by_invoice ["invoiceId"]`.
  - `siteSettings` gains `invoicePaymentInfo?: string`.
- **Auth:**
  - `ALL_PERMISSIONS` gains `"invoices"` (appended after `"users"`).
  - `roleFor(permissions: string[]): "manager" | "partner"` (exported): `"manager"` iff it includes every entry of `ALL_PERMISSIONS`.
  - `verifyToken` returns `role: session.adminUserId ? roleFor(permissions) : (session.role ?? "manager")`, and `login` uses `roleFor`.
  - `auth.grantInvoicesToFullAdmins` (internalMutation, no args): adds `"invoices"` to every `adminUsers` row that holds all 9 previous permissions; returns the count.
- **Test harness:**
  - devDeps `convex-test`, `@edge-runtime/vm`.
  - Server tests live in `convex/tests/*.test.ts`, start with `// @vitest-environment edge-runtime`, and build with `convexTest(schema, import.meta.glob("../**/*.ts"))`.
  - Export a helper `convex/tests/helpers.ts` → `makeAdmin(t, permissions: string[]): Promise<string /* session token */>`. It inserts an `adminUsers` row and an `adminSessions` row with `adminUserId`, expiring in 30 min.

- [ ] **Step 1:** Run `npm i -D convex-test @edge-runtime/vm`. Expected: installs. If the registry is blocked, stop and report.
- [ ] **Step 2:** Add `convex/tests/**` to vitest `include` alongside the existing pattern. Keep `environment: 'jsdom'` as the default; server tests override it per file.
- [ ] **Step 3: Write the failing tests** in `convex/tests/auth.invoices.test.ts`:
  - `"grantInvoicesToFullAdmins upgrades holders of all old permissions only"`: a full admin with the old 9 permissions gets `invoices`; an orders-only user is unchanged; the return value is 1.
  - `"verifyToken reports partner for a named orders-only account and manager for a full one"`.
- [ ] **Step 4:** Run `npx vitest run convex/tests`. Expected: FAIL.
- [ ] **Step 5:** Implement the schema, `roleFor`, the `verifyToken`/`login` change and the migration. Add `{ key: "invoices", label: "Invoices" }` to the Users.jsx list. Hand-add `invoices` and `invoiceMath` module entries to `convex/_generated/api.d.ts` the same way `checkout`/`pricing` were added.
- [ ] **Step 6:** Run `npx vitest run`. Expected: all pass, the old 94 included.
- [ ] **Step 7:** Commit `feat(invoices): schema, invoices permission, role reporting fix`.

---

### Task 3: Invoice lifecycle backend

**Files:**
- Create: `convex/invoices.ts`
- Modify: `convex/settings.ts`, `convex/crons.ts`
- Test: `convex/tests/invoices.test.ts`

**Interfaces:**
- **Consumes:**
  - From Task 1: `computeInvoice`, `computeCost`, `generateInvoiceCode`, `formatInvoiceNumber`, `Adjustment`.
  - From Task 2: `makeAdmin`.
  - `requirePermission`, `verifyAnyPermission`, `logAudit` from `auth.ts`.
- **Produces** (`api.invoices.*` unless marked internal); all take `adminToken: string`:
  - `create({ entity, maxItems?, closesAt?, dueDate?, notes? })` → `{ id, number, code }`. Requires `invoices`. Entity name 2–100 chars after trim.
    - **Code:** retry until `by_code` finds no match (max 10 tries).
    - **Number:** the next sequence for the current UTC year, via a `by_number` range query.
  - `update({ id, entity?, maxItems?, closesAt?, dueDate?, notes?, adjustments? })`: only when `open` or `issued`.
    - Each adjustment must have value ≥ 0, a label of 1–60 chars, and a percent ≤ 100.
  - `close({ id })`: open → issued; sets `issuedAt` and defaults `dueDate = issuedAt + 14*86400000` if unset.
  - `reopen({ id })`: issued → open.
  - `list({})` → `Array<{ _id, number, entity, status, code, createdAt, orderCount, itemCount, total }>`, newest first. Requires `invoices` or `orders`.
  - `get({ id })` returns:
    ```
    { invoice, orders: Order[], summary: ReturnType<typeof computeInvoice>,
      costLines: { qty: number; unitCost: number | null }[] | null, canEdit: boolean }
    ```
    - `costLines` is `null` unless the caller has `invoices`.
    - `unitCost`: `products.buyingPrice` by `productId`; for product sets, Σ component buying price × quantity as in `getProductSetById`; `null` if any part is unknown.
  - Internal `closeExpiredInvoices()`: every open invoice with `closesAt < now` moves to issued (same defaults as `close`).
  - Exported plain helper `issueInvoice(ctx, invoice, now)`, shared by `close`, the cron and Task 4.
- **Settings:**
  - `settings.getInvoicePaymentInfo({ adminToken })` → `string` (`""` if unset); requires `invoices` or `orders`.
  - `settings.updateInvoicePaymentInfo({ adminToken, text })`: requires `invoices`; max 1000 chars.
- **Cron:** register `"close invoices past their end date"`, hourly, → `internal.invoices.closeExpiredInvoices`.

- [ ] **Step 1: Write the failing tests:**
  - `"create returns a 6-char code and sequential numbers"`: two creates give `INV-<year>-0001` and `-0002`.
  - `"an orders-only admin can list and get but not create or update"`: create/update throw `Unauthorized`; `get` returns `costLines: null`, `canEdit: false`.
  - `"close sets issuedAt and a 14-day default due date; reopen returns to open"`.
  - `"update rejects adjustments with negative value or percent over 100"`.
  - `"update is refused on paid or cancelled invoices"`: patch the status directly in the test.
  - `"closeExpiredInvoices issues only open invoices past closesAt"`.
- [ ] **Step 2:** Run `npx vitest run convex/tests/invoices.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `invoices.ts`, the settings functions and the cron.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): invoice lifecycle backend`.

---

### Task 4: Code at checkout (backend)

**Files:**
- Modify: `convex/invoices.ts`, `convex/orders.ts` (`checkoutArgs`, `createOrder`, `getByOrderIdPublic`), `convex/checkout.ts`
- Test: `convex/tests/invoiceCheckout.test.ts`

**Interfaces:**
- **Consumes:** `normalizeCode`, `issueInvoice`.
- **Produces:**
  - `invoices.checkCode({ code })` (public **mutation**) → `{ entityName: string }`, or throws `ConvexError` with one of:
    - "This group order code isn't valid."
    - "This group order is closed."
    - "Too many attempts. Please try again later."
  - Exported helper `findOpenInvoiceByCode(ctx, rawCode, now): Promise<Doc<"invoices">>`. It throws the same errors and records failures.
  - **Rate limit:** a single `invoiceCodeAttempts` row with a 1-hour window. At **50** failures in the window, every lookup throws "Too many attempts". This is global by design, since there is no IP in a mutation.
  - `checkoutArgs` gains `invoiceCode: v.optional(v.string())`.
  - `createOrder` with `invoiceCode`:
    - Rejects `referralCode`/`couponApplied` ("Referral codes and coupons can't be used on a group order.").
    - Rejects carts that push linked `itemCount` past `maxItems` ("This group order is full.").
    - Inserts with `status: "Invoiced"`, `paymentMethod: "invoice"`, `invoiceId`, `invoiceSource: "code"`, and statusHistory `[{status:"Invoiced"}]`.
    - Calls `issueInvoice` when the count reaches `maxItems` exactly.
    - Returns `{ orderId, invoiced: true, customer, total, paymentLines: [] }`.
  - `placeOrder` return type: `{ orderId: string; checkoutUrl?: string; invoiced?: boolean }`. When `invoiced`, it returns right after `createOrder` without NabooPay.
  - `getByOrderIdPublic` adds `groupOrder: { entityName: string } | null`.

- [ ] **Step 1: Write the failing tests**, seeding one product through `t.run`:
  - `"checkCode accepts a lowercase code with a dash and returns the entity name"`.
  - `"checkCode rejects unknown codes and issued invoices"`.
  - `"after 50 failed codes even a valid code is refused for the hour"`: use `vi.useFakeTimers` / `vi.setSystemTime` to show it clears after 1h.
  - `"createOrder with a code creates an Invoiced order linked to the invoice"`.
  - `"rejects a code order combined with a referral code or coupon"`.
  - `"rejects a code order when the cart would exceed maxItems"`: maxItems 3; an order of qty 2 is OK, then a second of qty 2 is rejected.
  - `"reaching maxItems exactly issues the invoice"`.
  - `"expireStaleOrders leaves Invoiced orders alone"`.
  - `"getByOrderIdPublic reports the group entity"`.
- [ ] **Step 2:** Run `npx vitest run convex/tests/invoiceCheckout.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the code path; the `placeOrder` branch is in `convex/checkout.ts`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): group order code at checkout`.

---

### Task 5: Linking, removal, cancel, guards, webhook

**Files:**
- Modify: `convex/invoices.ts`, `convex/orders.ts` (`updateByNabooPayId`, `updateStatus`, `bulkUpdateStatus`, `toggleGift`, `updateOrderItems`, `deleteOrder`, `clearAllOrders`), `convex/naboopay.ts`
- Test: `convex/tests/invoiceLinking.test.ts`

**Interfaces:**
- **Produces:**
  - `invoices.linkOrders({ adminToken, invoiceId, orderIds })` → `{ linked: number }`. Requires `invoices`; the invoice must be `open`. Each order must have status `Pending Payment`, `Expired` or `Failed`, and no `invoiceId`; otherwise the whole call throws, naming the order.
    - Sets `preInvoiceStatus` = the old status, `invoiceSource: "manual"`, and status `Invoiced` with a history entry.
    - For orders with `naboopayOrderId`, it schedules `internal.naboopay.deleteTransactionInternal({ naboopayOrderId })` with `runAfter(0)`. This is best effort: the action logs and swallows errors.
  - `invoices.removeOrder({ adminToken, invoiceId, orderId })`: the invoice must be `open` or `issued`.
    - Code orders become `Cancelled`; manual orders go back to `preInvoiceStatus`.
    - Both are unlinked: clear `invoiceId`, `invoiceSource` and `preInvoiceStatus`.
  - `invoices.cancel({ adminToken, id })`: open/issued → cancelled, with `cancelledAt`. Every linked order is treated as in `removeOrder`. The audit details list the affected order IDs.
  - Exported helper in `orders.ts`: `runPostPaymentHooks(ctx, order): Promise<void>`. It is the referral/coupon block now inline in `updateByNabooPayId`, moved verbatim, and the webhook calls it.
  - Exported helper `assertInvoiceAllows(ctx, order, change: "status" | "gift" | "delete" | "items", newStatus?: string)`:
    - Does nothing if there is no `invoiceId`.
    - Invoice not `paid`:
      - `status` throws "This order belongs to invoice INV-…; change it from the invoice."
      - `items` is allowed only while `open`/`issued`.
    - Invoice `paid`:
      - `status` is allowed only for `Paid`/`Processing`/`Shipped`/`Delivered`.
      - `items` throws.
    - `gift` and `delete` always throw.
  - Guard wiring:
    - `updateStatus`, `bulkUpdateStatus` (check all orders first, then write), `toggleGift`, `updateOrderItems` and `deleteOrder` call it.
    - `clearAllOrders` skips linked orders and reports "N linked orders kept" in its audit details.
  - `updateOrderItems` now also recomputes `logoFees` with `logoFeePerUnit` from `pricing.ts`: total = subtotal + logoFees + deliveryFee − discounts.
  - **Webhook** (`updateByNabooPayId`), when the order has `invoiceId`:
    - Invoice `paid`: write audit `invoice.paid_twice` ("paid twice — refund the member"), leave the order unchanged and return.
    - Otherwise, on a paid status: unlink, set `Paid`, call `runPostPaymentHooks`, and write audit `invoice.order_paid_directly`.
    - Other statuses are ignored for linked orders.

- [ ] **Step 1: Write the failing tests:**
  - `"linkOrders accepts Expired/Pending Payment/Failed and refuses Paid or already linked orders"`.
  - `"removeOrder restores a manual order's previous status and cancels a code order"`.
  - `"cancel unlinks every order using the same rules"`.
  - `"updateStatus to Processing is refused while the invoice is unpaid and allowed after paid"`: set the invoice status to paid directly.
  - `"bulkUpdateStatus refuses the whole batch if any order is locked"`.
  - `"toggleGift and deleteOrder are refused on linked orders; clearAllOrders keeps them"`.
  - `"updateOrderItems keeps logo fees in the total"`.
  - `"webhook paid for a linked order on an unpaid invoice unlinks it and marks it Paid"`.
  - `"webhook paid after the invoice is paid keeps the order and logs paid_twice"`.
- [ ] **Step 2:** Run `npx vitest run convex/tests/invoiceLinking.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add `deleteTransactionInternal` (an `internalAction`) to `naboopay.ts`, reusing the HTTP call that `deleteTransaction` makes.
- [ ] **Step 4:** Run `npx vitest run`. Expected: everything passes.
- [ ] **Step 5:** Commit `feat(invoices): link/remove/cancel orders and lock linked orders`.

---

### Task 6: Mark paid + dashboard query

**Files:**
- Modify: `convex/invoices.ts`
- Test: `convex/tests/invoicePaid.test.ts`

**Interfaces:**
- **Produces:**
  - `invoices.markPaid({ adminToken, id })`: requires `invoices`; status `open` or `issued`.
    - Refuses when there are 0 linked orders ("Add at least one order first.") or when `summary.total <= 0`.
    - In the same mutation:
      - Sets `issuedAt` if missing.
      - Promotes each linked order still `Invoiced` to `Paid` (with history) and calls `runPostPaymentHooks` for each.
      - Sets `paidAt` and `paidSnapshot = { ordersTotal, adjustmentsTotal, total }` from `computeInvoice`.
      - Writes the audit `invoice.paid`.
  - `invoices.dashboardSummary({ adminToken })` → `{ paid: { paidAt: number; adjustmentsTotal: number }[]; unpaidInvoiceIds: string[] }`. Requires `dashboard`.
  - `invoices.get` returns `canEdit: false` once paid; `summary` is still computed live for display.

- [ ] **Step 1: Write the failing tests:**
  - `"markPaid promotes Invoiced orders, snapshots totals and is idempotent-safe"`: a second call throws.
  - `"markPaid refuses an empty invoice and a non-positive total"`: a 100% discount gives total 0.
  - `"markPaid runs referral tracking for a manually linked order with a referral code"`: assert `referralTracked: true`.
  - `"dashboardSummary returns paid adjustments and unpaid invoice ids; requires dashboard"`.
- [ ] **Step 2:** Run `npx vitest run convex/tests/invoicePaid.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): mark invoice paid`.

---

### Task 7: Storefront: code field and confirmation

**Files:**
- Modify: `src/pages/Checkout.jsx`, `src/pages/OrderSuccess.jsx`
- Test: `src/pages/Checkout.groupOrder.test.jsx`, extend `src/pages/OrderSuccess` coverage in the same file or `OrderSuccess.test.jsx`

**Interfaces:**
- **Consumes:**
  - `api.invoices.checkCode`.
  - `api.checkout.placeOrder` with `invoiceCode`, which returns `invoiced`.
  - `getByOrderIdPublic().groupOrder`.

**UI rules:**
- A collapsible "Group order code" section above the referral section, with an input and an "Apply" button.
- **On success:** state is `{ code, entityName }`.
  - The banner reads "Ordering as part of {entityName}. Nothing to pay now." It has a "Remove" link that clears it.
  - The referral and coupon sections are not rendered.
  - The submit button reads "Place group order".
- **On submit:** pass `invoiceCode`. If the result has `invoiced`, `navigate(\`/order/success/${orderId}\`)`; otherwise redirect to `checkoutUrl` as today.
- **OrderSuccess:** when `groupOrder` is set (or status is `Invoiced`), show "Your order was added to {entityName}'s group order." with a neutral (not pending/expired) style.

- [ ] **Step 1: Write the failing tests** (mock `convex/react` per the CLAUDE.md pattern; `useMutation` returns a `vi.fn` resolving `{ entityName: "Robotics Club" }`):
  - `"applying a group code shows the banner and hides referral and coupon"`.
  - `"placing a group order navigates to the success page without redirecting to payment"`: assert `placeOrder` was called with `invoiceCode` and `window.location.href` was not set.
  - `"shows the server error for an invalid code"`.
  - `"OrderSuccess shows the group order message"`.
- [ ] **Step 2:** Run `npx vitest run src/pages/Checkout.groupOrder.test.jsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): group order code at checkout UI`.

---

### Task 8: Admin invoices pages and live panel

**Files:**
- Create: `src/pages/admin/Invoices.jsx`, `src/pages/admin/InvoiceDetail.jsx`, `src/components/admin/invoice/ProfitPanel.jsx`, `src/components/admin/invoice/AdjustmentsEditor.jsx`
- Modify: `src/App.jsx` (routes), `src/components/admin/AdminLayout.jsx` (nav)
- Test: `src/components/admin/invoice/ProfitPanel.test.jsx`, `src/pages/admin/InvoiceDetail.test.jsx`

**Interfaces:**
- **Consumes:**
  - Task 1 `computeInvoice`, `computeCost`, `profitSummary`.
  - Task 3, 5 and 6 `api.invoices.*`.
  - The settings payment-info functions.
  - `useAdmin().hasPermission`.
- **Produces:**
  - `<ProfitPanel summary={ReturnType<computeInvoice>} cost={{cost, unknownItems} | null} />` renders: Orders total, each adjustment, Invoice total, and, when `cost` is non-null, Cost, Profit (prefixed "≥ " when incomplete), Margin %, and "Cost unknown for N items".
  - `<AdjustmentsEditor value={Adjustment[]} onChange={(next) => void} disabled={boolean} />`: rows have label, Discount/Fee, Fixed/Percent and value, plus add/remove/move up/move down. New ids come from `crypto.randomUUID()`.
  - **Routes:**
    - `/admin/invoices` and `/admin/invoices/:id` are wrapped in a new `PermissionRoute` (in `App.jsx`), with `anyOf={["invoices","orders"]}`, that redirects to `/admin/orders` otherwise.
    - The nav item "Invoices" (lucide `FileText`) is visible when `hasPermission("invoices") || hasPermission("orders")`.

**Page behaviour:**
- **List:**
  - A table with number, entity, status chip, orders, items, total and created date, linking to the detail page.
  - "New invoice" (only with `invoices`) opens a modal with entity name\*, contact name, phone, email, item limit, end date, due date and notes. On save it navigates to the detail page.
  - A "Payment details" textarea card (only with `invoices`) saves `invoicePaymentInfo`.
- **Detail:**
  - A header with number, status and entity.
  - A code card with the code in large monospace, a copy button, and "Accepting orders" / "Closed".
  - The aggregated lines table from `summary`.
  - `AdjustmentsEditor`, bound to a **draft** state initialised from the invoice. `ProfitPanel` is computed client-side from `computeInvoice(orders, draft)` and `computeCost(costLines)`, so numbers update as you type. "Save adjustments" calls `update`.
  - A linked-orders table with order ID, member, items summary, status, and a Remove button while not paid.
  - Actions by status:
    - Close (open)
    - Reopen (issued)
    - Mark paid (open/issued; confirm dialog showing the total)
    - Cancel (open/issued; confirm dialog naming what happens to orders)
    - Download PDF (always; wired in Task 9)
  - **Read-only mode:** without `invoices` or when `canEdit` is false, there are no edit controls and no ProfitPanel cost rows.

- [ ] **Step 1: Write the failing tests:**
  - `"ProfitPanel shows profit and margin when cost is complete"`: summary total 292550, cost 180000; expect "112,550 CFA" and "38.5%".
  - `"ProfitPanel prefixes profit with ≥ and warns when cost is unknown"`.
  - `"InvoiceDetail updates the total live when a discount is added"`: mock `useQuery` to return a `get` payload, add a 10% discount row, and expect the new total text.
  - `"InvoiceDetail hides edit controls for an orders-only admin"`.
- [ ] **Step 2:** Run `npx vitest run src/components/admin/invoice src/pages/admin/InvoiceDetail.test.jsx`. Expected: FAIL.
- [ ] **Step 3:** Implement, following the existing admin page styling (Orders.jsx cards, navy/orange, 2rem radii, lucide icons).
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): admin invoices pages with live profit panel`.

---

### Task 9: PDF

**Files:**
- Create: `src/utils/invoicePdf.js`
- Modify: `src/pages/admin/InvoiceDetail.jsx` (Download button), `package.json`
- Test: `src/utils/invoicePdf.test.js`

**Interfaces:**
- **Produces:**
  - `buildInvoicePdfModel({ invoice, summary, paymentInfo })` (pure) returns:
    ```
    { fileName: string; watermark: "DRAFT" | "PAID" | "CANCELLED" | null;
      header: { number: string; issued: string | null; due: string | null };
      billedTo: string[];  // non-empty entity fields
      rows: [string, string, string, string][];   // item, qty, unit price, amount
      total: string; paymentInfo: string; notes: string }
    ```
    - `rows`: item lines; then "Additional logo fees", "Member discounts" (if > 0), "Other order adjustments" (if ≠ 0), and "Delivery" (if order delivery fees > 0); then one row per adjustment line. A percent label reads `"<label> (10%)"`.
    - Amounts use `formatPrice` with every `−` replaced by `-`, and negatives are written `-31,950 CFA`.
    - Dates are formatted `9 Dec 2026` (`en-GB`, day numeric, month short, year numeric).
    - `fileName = \`${number}_${slug(entity.name)}.pdf\``, where `slug` lowercases, turns non-alphanumerics into `-`, and trims dashes.
  - `downloadInvoicePdf(input): Promise<void>`: `const { jsPDF } = await import("jspdf"); await import("jspdf-autotable");`, then draws the model in the spec's layout (logo text, header block, billed-to, autotable, TOTAL, payment, notes, footer "Life at DAUST Store · shop.daustgov.com"), draws the rotated light-grey watermark when set, and calls `doc.save(fileName)`.

- [ ] **Step 1:** Run `npm i jspdf jspdf-autotable`.
- [ ] **Step 2: Write the failing tests** for `buildInvoicePdfModel`:
  - The spec example gives rows ending in `["Bulk discount (10%)", "", "", "-31,950 CFA"]` and `["Delivery to Ngor", "", "", "5,000 CFA"]`, with total `"292,550 CFA"`.
  - `"no row or total contains the U+2212 minus sign"`.
  - The watermark per status.
  - `fileName` for the entity "Robotics Club (DAUST)" is `"INV-2026-0001_robotics-club-daust.pdf"`.
- [ ] **Step 3:** Run `npx vitest run src/utils/invoicePdf.test.js`. Expected: FAIL.
- [ ] **Step 4:** Implement both functions, and wire the Download button (show a spinner while generating; `toast`/alert on error).
- [ ] **Step 5:** Run `npx vitest run && npm run build`. Expected: PASS. Then run `grep -l jspdf dist/assets/*.js`: the jsPDF code must be in a separate chunk, not in the `index-*.js` entry chunk.
- [ ] **Step 6:** Commit `feat(invoices): PDF download`.

---

### Task 10: Orders page integration + packing slip fixes

**Files:**
- Create: `src/utils/escapeHtml.js`
- Modify: `src/pages/admin/Orders.jsx`
- Test: `src/utils/escapeHtml.test.js`, `src/pages/admin/Orders.invoice.test.jsx`

**Interfaces:**
- **Consumes:** `api.invoices.list`, `api.invoices.linkOrders`.
- **Produces:** `escapeHtml(value: unknown): string`, which escapes `& < > " '` and maps null/undefined to `""`.

**Changes:**
- **Statuses:** add `"Invoiced"` to the status filters/chips and to `PARTNER_STATUSES`.
- **Bulk action:** "Add to invoice…" (only with `invoices`) opens a picker of `open` invoices and calls `linkOrders` with the selected IDs. Server errors are shown as-is.
- **Linked orders:**
  - Each one shows a badge with its invoice number, linking to `/admin/invoices/:id`. Build the number map from `invoices.list`.
  - Status buttons, the gift toggle, delete and edit items are hidden when the invoice isn't paid (items edit stays while open/issued). The server enforces this anyway.
- **Packing slip:**
  - Every interpolated order/customer/item value goes through `escapeHtml`.
  - The totals block shows Subtotal, "Additional logo fees" (if > 0), "Referral discount" and "Coupon discount" (if > 0), Delivery, and Total. Remove "Early Discount (15%)".
  - Linked orders print "Invoice: INV-…".

- [ ] **Step 1: Write the failing tests:**
  - `escapeHtml('<img src=x onerror=alert(1)>')` gives `"&lt;img src=x onerror=alert(1)&gt;"`, and quotes and `&` are escaped.
  - `"Orders shows the invoice badge and hides status buttons for an unpaid linked order"`.
  - `"packing slip HTML escapes the customer name and has no Early Discount line"`: export the slip HTML builder from Orders.jsx as `buildPackingSlipHtml(order, invoiceNumber?)` so it's testable.
- [ ] **Step 2:** Run `npx vitest run src/utils/escapeHtml.test.js src/pages/admin/Orders.invoice.test.jsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): orders page integration; fix packing slip escaping and totals`.

---

### Task 11: Dashboard

**Files:**
- Create: `src/utils/revenue.js`
- Modify: `src/pages/admin/Dashboard.jsx` (lines ~64, 92–93, 126–128, 150–157, 312)
- Test: `src/utils/revenue.test.js`, extend `Dashboard` test if one exists, else `src/pages/admin/Dashboard.invoice.test.jsx`

**Interfaces:**
- **Consumes:** `api.invoices.dashboardSummary`.
- **Produces:**
  - `CONFIRMED_STATUSES = ["Paid","Processing","Shipped","Delivered"]`.
  - `isRevenueOrder(order, unpaidInvoiceIds: Set<string>): boolean`: confirmed, not a gift, and not linked to an unpaid invoice.
  - `invoiceAdjustmentsInRange(paid, start, end): number`.

**Changes:**
- Replace every inline confirmed check with `isRevenueOrder`.
- Total Revenue and Net Profit add Σ `adjustmentsTotal` of all paid invoices.
- The 14-day chart adds each invoice's `adjustmentsTotal` on the day of `paidAt` (via `invoiceAdjustmentsInRange`).
- The per-product table is unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `isRevenueOrder` is true for a Paid order with no invoice, false for a Processing order whose invoiceId is in the unpaid set, and false for gifts.
  - `invoiceAdjustmentsInRange` sums only `paidAt` values within [start, end).
  - Dashboard: with one paid invoice with adjustmentsTotal -26950 and a linked Paid order of 319500, Total Revenue shows "292,550 CFA".
- [ ] **Step 2:** Run `npx vitest run src/utils/revenue.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(invoices): count paid invoices in the dashboard`.

---

### Task 12: Docs and full verification

**Files:** `CLAUDE.md` (schema list + permissions), `docs/BUSINESS_LOGIC.md` (new "Group invoices" section: lifecycle, money rules, locks), `docs/KNOWN_ISSUES.md` (global code rate limit can be exhausted by an attacker; the `-` vs `−` note).

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** Run `npx vitest run && npm run lint && npm run build`. Expected: all tests pass, 0 lint errors, build OK.
- [ ] **Step 3:** Typecheck the Convex code with the scratchpad TypeScript set-up used earlier in this branch (`tsc --noEmit -p <temp tsconfig including convex/>`). Expected: no new errors.
- [ ] **Step 4:** Commit `docs: group invoices` and push to `claude/happy-cerf-9zpdva`.
- [ ] **Step 5:** Write the deploy checklist for the owner's local Claude:
  1. `npx convex deploy`
  2. Run `auth:grantInvoicesToFullAdmins` once from the Convex dashboard. **Before** anyone logs in again: until then, full admins show as partner in the UI.
  3. Set the payment details text.
  4. Manual run-through from the spec's Testing section on a preview deployment.
