# Group Invoices: Design

Date: 2026-12-09 · Status: draft for approval · Repo: DAUST-SG/DaShop

## Why

Clubs, departments and other organisations ("entities") order in bulk: e.g. 22 hoodies,
each with its own size, colour, hoodie type and logos, paid for by the entity in one
payment. Today the workaround is: members check out on the site and abandon the NabooPay
payment. The admin then hunts for those unpaid orders, which expire after an hour anyway.
There is no invoice to send the entity, and no record linking the orders together.

We want the admin to create an invoice for an entity, get a short **group order code**,
and have members enter that code at checkout. Their orders then attach to the invoice
automatically, without paying. The entity pays the whole invoice at once. Uniwear (the
production partner) can see which orders belong to which invoice and whether it's paid.

## Goals

- The admin creates an invoice for an entity and gets a random 6-character code.
- Members order on the site with their own specs, enter the code at checkout, skip
  payment, and their order attaches to the invoice.
- The invoice shows **aggregated quantities** (e.g. "20 × Hoodie, 2 × T-shirt"), not
  individual orders. Admin-added adjustment lines (discount, delivery fee) can be added.
- While editing, the admin sees **live revenue, cost, profit and margin**.
- A **real PDF file** is downloaded from the admin (option B: generated in the browser).
- Marking the invoice **Paid** marks all its orders Paid. Paid invoices count in the
  **dashboard** revenue and profit, adjustments included.
- Uniwear sees invoices and their linked orders (paid or not), read-only.
- A fallback: the admin can manually add an existing order to an open invoice.

## Non-goals

- Paying an invoice online (NabooPay) or partial payments. Payment is recorded by hand.
- Emailing or sending the invoice from the system. The admin downloads the PDF and sends it.
- Tax/VAT, multiple currencies, credit notes.
- Approval of each order by the entity's contact person (explicitly decided against).
- Editing a member's order items from the invoice screen. The existing order editor stays.

## Anti-goals (failure even if it "works")

- Strangers adding orders to an entity's bill. The code must stop working when the
  invoice closes, and must not be guessable.
- The PDF, the admin screen and the dashboard disagreeing on totals. Every printed line
  must add up to the printed total, and the dashboard must count the same amount.
- Uniwear (or anyone without the `invoices` permission) changing amounts or statuses.
- Group orders leaking into the 1-hour expiry, or being payable through NabooPay.

## Decisions made with the owner

1. Invoice-first with a code (the owner's idea), plus manual linking as a fallback.
2. Code controls: the code works only while the invoice is **Open**; optional automatic
   end date; optional item limit ("accept at most 25 items"); the admin can remove any
   order from an open invoice; codes are random, and wrong guesses are rate-limited.
3. The entity pays the whole invoice at once; the admin marks it Paid, which marks all
   linked orders Paid.
4. Adjustment lines with a label: discounts and fees such as delivery, fixed amount or
   percentage.
5. Live panel shows revenue **and** profit (cost from product buying prices).
6. Invoice totals count in the dashboard.
7. PDF approach **B**: a real PDF generated in the browser.

## Approaches considered (for the PDF)

- **A. Print-ready page + browser "Save as PDF".** No dependencies; matches the packing
  slip; appearance varies slightly by browser and needs an extra click. Not chosen.
- **B. Generate a PDF file in the browser (chosen).** Same file on every device, one-tap
  download, easy to share on WhatsApp/email. Costs a library (~300 KB, loaded only in the
  admin) and a separate layout from the screen version.
- **C. Generate on the Convex server.** Rejected: Convex functions can't easily run PDF or
  headless-browser tooling. More moving parts, no benefit.

Builder's call, stated here: use **jsPDF + jspdf-autotable**, dynamically imported
(`import()`) only when "Download PDF" is clicked, so the storefront bundle is unaffected.

## Lifecycle

```
Open ──(close / end date / limit reached)──▶ Issued (unpaid) ──(mark paid)──▶ Paid
  │                                              │
  └──────────────(cancel)────────────────────────┴──▶ Cancelled
```

- **Open:** the code accepts new orders. Adjustments and entity details are editable.
  The PDF can be downloaded, watermarked "DRAFT – still collecting orders".
- **Issued:** the code no longer works. Entity details, due date and adjustments are
  still editable (e.g. to negotiate the discount). Orders can be removed but not added.
  The admin may **reopen** to Open.
- **Paid:** read-only. All linked orders become `Paid` (statusHistory entry added). The
  totals are snapshotted (see Data).
- **Cancelled:** read-only; the code is dead.
  - Owner-facing change from the earlier conversation ("frees its orders"): orders that
    came in **through the code** are set to `Cancelled`, since they were never payable on
    their own.
  - **Manually linked** orders are unlinked and set back to `Expired`, as before linking.
  - Flag this to the owner when presenting.
- Reaching the item limit, or the end date passing, moves Open → Issued automatically
  (end date: checked by the existing hourly cron and at checkout).

## Data

New table `invoices`:

| Field | Notes |
|---|---|
| `number` | `INV-YYYY-NNNN`, sequential per year, assigned at creation |
| `code` | 6 characters from an unambiguous alphabet (no 0/O/1/I/L), unique; index `by_code` |
| `status` | `"open" \| "issued" \| "paid" \| "cancelled"`; index `by_status` |
| `entity` | `{ name, contactName?, phone?, email? }`; name required |
| `adjustments` | array of `{ id, label, kind: "discount" \| "fee", mode: "fixed" \| "percent", value }` |
| `maxItems?` | optional item limit (sum of item quantities across linked orders) |
| `closesAt?` | optional automatic end date |
| `dueDate` | defaults to issue date + 14 days, editable |
| `notes?` | free text printed on the invoice |
| `createdAt`, `createdBy`, `issuedAt?`, `paidAt?`, `cancelledAt?` | timestamps / actor |
| `paidSnapshot?` | set when marked Paid: `{ ordersTotal, adjustmentsTotal, total }` |

Orders gain `invoiceId?: Id<"invoices">` (index `by_invoice`) and a new status
**`"Invoiced"`**. A group order has `paymentMethod: "invoice"` and no NabooPay transaction.

`siteSettings` gains `invoicePaymentInfo?: string`, edited in the admin and printed on
every invoice (e.g. Wave and Orange Money numbers).

Totals are **computed**, not stored, until Paid (then snapshotted), so the invoice always
reflects its current orders.

## Money rules (single pure module, unit-tested)

New `convex/invoiceMath.ts`, pure like `convex/pricing.ts` and used by both server and admin UI:

- **Item lines:** group every linked order's items by product name + unit price, summing
  quantities. Product sets are one line per set name.
- **Logo fees:** sum of the orders' `logoFees`, one line.
- **Member discounts:** sum of referral and coupon discounts, one negative line. Only
  manually linked orders can have them; code orders can't.
- **Orders total** = Σ linked orders' `total`. It equals item lines + logo fees − member
  discounts + order delivery fees. **Assert this.**
- **Adjustments**, applied in list order:
  - Percent mode applies to the **merchandise base** = item lines + logo fees − member
    discounts (i.e. orders total minus the orders' own delivery fees). It's rounded to the
    nearest CFA. It is never applied to delivery or to other adjustment lines.
  - Unlike referral/coupon codes, an admin bulk discount **does** cover logo fees and
    quarter zips: the admin chose it deliberately.
  - Discounts subtract; fees add.
- **Invoice total** = orders total + Σ fees − Σ discounts. It must be > 0 to issue.
- **Cost** = Σ item qty × current product `buyingPrice`. Items whose product has no buying
  price are counted as "cost unknown for N items" and left out of cost (never guessed).
  Product sets: Σ component buying prices × quantities, as `getProductSetById` already
  does.
- **Profit** = total − cost (only when cost is known for all items, otherwise shown as
  "≥ X" with the unknown-count warning). **Margin** = profit / total.
- Delivery fees count as revenue; no delivery cost is modelled.

## Checkout (storefront)

- **Field:** a "Group order code" field on the checkout page, collapsible like the
  referral field. "Apply" calls a **mutation** `invoices.checkCode({ code })` that:
  - returns `{ entityName }` for an Open invoice, or an error;
  - counts failed lookups in a small table to rate-limit guessing (e.g. at most 20 failed
    codes per hour overall, after which lookups fail with "try again later"). The exact
    throttle is the builder's call.
- **Once applied:**
  - The page shows "Ordering as part of <entity>. Nothing to pay now."
  - The referral and coupon fields are hidden.
  - The submit button reads "Place group order".
- **Placing the order:** `checkout.placeOrder` accepts an optional `invoiceCode`. With it,
  `orders.createOrder`:
  - re-validates the invoice (Open, end date not passed, item limit not exceeded by this
    cart);
  - rejects referral/coupon;
  - prices the cart exactly as today;
  - creates the order with status `Invoiced`, `paymentMethod: "invoice"` and `invoiceId`;
  - **does not** call NabooPay;
  - moves the invoice to Issued if the limit is now reached.
- **Confirmation:** `placeOrder` returns `{ orderId, invoiced: true }`. The browser goes
  to `/order/success/:orderId`, which (via `getByOrderIdPublic`, extended with
  `invoiced` + entity name) says "Your order was added to <entity>'s group order."
- **Expiry:** `Invoiced` orders are not `Pending Payment`, so the hourly expiry never
  touches them.

## Admin

- **Permission:** new `invoices` permission (added to `ALL_PERMISSIONS` in
  `convex/auth.ts` and to the list in `src/pages/admin/Users.jsx`).
  - Create, edit, close, reopen, mark paid, cancel, remove or link orders, and edit
    payment info: `invoices`.
  - View the invoice list, an invoice's details, its linked orders, and download the PDF:
    `invoices` **or** `orders` (so Uniwear can view).
- **Invoices page** (`/admin/invoices`, sidebar entry):
  - A list with number, entity, status, item count, total and created date.
  - "New invoice" opens a form: entity name and contact, optional item limit, end date,
    due date, notes.
  - After saving, it shows the **code** with a copy button.
- **Invoice detail:**
  - Entity and settings.
  - The code, with its state (accepting orders / closed).
  - Aggregated lines; the adjustments editor (add/remove/reorder: label, discount/fee,
    fixed/percent, value).
  - The **live panel**: orders total, adjustments, invoice total, cost, profit, margin,
    and the unknown-cost warning.
  - The linked orders: order number, member name, items, status, and a remove button
    while not Paid.
  - Actions: Close, Reopen, Mark paid (with confirmation), Cancel (with confirmation),
    Download PDF.
  - Read-only for users with only `orders`.
- **Orders page:**
  - Multi-select gains "Add to invoice…", listing Open invoices; only orders that are not
    Paid and not already linked can be added. Linked orders become `Invoiced`. If an order
    has a pending NabooPay transaction, try to delete it with the existing
    `deleteTransaction` action (best effort).
  - Each order shows its invoice number as a badge linking to the invoice.
  - `Invoiced` is added to the status filters, and to Uniwear's visible statuses
    (`PARTNER_STATUSES`).
- **Webhook edge case:** if NabooPay reports `paid` for an order that is `Invoiced` (a
  member paid before being linked), mark that order `Paid`, unlink it from the invoice
  and write an audit-log entry. It's no longer billed to the entity.
- **Settings:** "Invoice payment details" textarea (under Hero/Settings or on the
  Invoices page), stored in `siteSettings.invoicePaymentInfo`.
- **Audit log:** every invoice action (`invoice.create/update/close/reopen/paid/cancel/
  add_order/remove_order`) through `logAudit`.

## Linked orders: rules (from the builder review)

- **Which orders can be linked by hand:** only `Pending Payment`, `Expired` and `Failed`
  orders, i.e. orders nobody has paid for. The order's status before linking is stored
  (`preInvoiceStatus`) and restored if it's removed from the invoice or the invoice is
  cancelled. This replaces the "set back to Expired" rule above.
- **Orders placed with the code** have no earlier status. When removed or when the
  invoice is cancelled, they become `Cancelled`.
- **Fulfilment vs payment are separate.** `invoiceId` plus the invoice's status is the
  payment truth for a linked order.
  - **Owner's decision: no production before payment.** While the invoice isn't Paid,
    linked orders can't be moved to Processing / Shipped / Delivered. They stay
    `Invoiced`; this is blocked server-side in `updateStatus` / `bulkUpdateStatus`, and the
    buttons are hidden in the UI.
  - Once the invoice is Paid, the orders follow the normal fulfilment flow.
  - **Mark paid** only promotes orders still in `Invoiced` to `Paid`. It never moves an
    order backwards.
  - **Dashboard:** an order linked to an invoice that isn't Paid is **not** counted as
    revenue, whatever its status.
- **Locks while linked:**
  - On orders linked to any invoice, these are blocked server-side: setting status to
    `Paid`, `Refunded` or `Pending Payment` by hand, `toggleGift`, `deleteOrder`, and
    inclusion in `clearAllOrders`. The invoice is the only way to pay them.
  - `updateOrderItems` is allowed only while the invoice is Open or Issued. It's blocked
    once Paid, so the snapshot, PDF and dashboard can't drift.
  - Cancelling a single linked order = removing it from the invoice (the invoice action).
- **Webhook after the invoice was paid:** if NabooPay reports `paid` for an order whose
  invoice is already Paid, don't unlink it. Keep it on the invoice and write an audit-log
  entry flagged "paid twice — refund the member". Before the invoice is paid: unlink and
  mark Paid as stated above.

## Mark paid → side effects

- **One mutation** does all of the following:
  - sets every linked order to `Paid` with a statusHistory entry;
  - runs the same post-payment hooks as the webhook for any manually linked order with a
    referral code or coupon (`trackReferral` / `redeemCoupon`, guarded by
    `referralTracked`);
  - sets `paidAt` and `paidSnapshot`;
  - writes the audit log entry.
- Extract the post-payment hook from `orders.updateByNabooPayId` into a shared helper, so
  the webhook and invoices behave identically.

## Dashboard

- **Orders:** linked orders become `Paid`, so their `total` is already counted by the
  existing logic (`CONFIRMED_STATUSES`).
- **Adjustments:** the dashboard also loads paid invoices (a new query, `dashboard`
  permission) and adds each invoice's `paidSnapshot.adjustmentsTotal` (fees − discounts):
  - to Total Revenue and Net Profit;
  - to the 14-day revenue chart on the day of `paidAt`.
- **Not in the per-product sales table.** Adjustments are an invoice-level line there,
  not per product.
- **Gift flag:** gift orders stay excluded, as today. Invoice orders aren't gifts.

## PDF layout

```
[logo] LIFE AT DAUST                          INVOICE INV-2026-0001
                                              Issued 9 Dec 2026 · Due 23 Dec 2026
Billed to: <entity name>
           <contact> · <phone> · <email>

Item                         Qty    Unit price         Amount
Hoodie                        20    15,000 CFA     300,000 CFA
T-shirt                        2     7,500 CFA      15,000 CFA
Additional logo fees                                 6,500 CFA
Member discounts                                    -2,000 CFA   (only if any)
Bulk discount (10%)                                -31,950 CFA
Delivery to Ngor                                     5,000 CFA
                                        TOTAL      292,550 CFA

Payment: <siteSettings.invoicePaymentInfo>
Notes:   <notes>
Life at DAUST Store · shop.daustgov.com
```

- Use ASCII hyphen-minus for negatives. jsPDF's standard fonts don't have the "−" glyph,
  but French accents are fine.
- Watermark "DRAFT" while Open. "PAID" stamp once Paid, "CANCELLED" when cancelled.
- File name `INV-2026-0001_<entity-slug>.pdf`.

## Packing slip fixes (owner agreed, same area of code)

`src/pages/admin/Orders.jsx` print function:

- **Escape all order data** before writing it into the print window. Customer name, phone,
  location and item fields are customer-controlled, and are currently an XSS into the
  admin session.
- **Fix the totals lines:** show logo fees and referral/coupon discounts, drop the stale
  "Early Discount (15%)" line, and show the invoice number for linked orders.

## Testing

- Unit tests for `invoiceMath.ts`:
  - aggregation;
  - percent/fixed adjustments and rounding;
  - lines-sum-to-total;
  - unknown cost.
- Unit tests for the code generator (alphabet, length).
- Component tests:
  - the checkout code flow (applied state hides referral/coupon, button text);
  - the live panel numbers.
- Manual checks on a preview deployment:
  - create an invoice, place 2 orders with the code, try an invalid code, hit the limit,
    download the PDF, mark paid, check the dashboard numbers;
  - check that a user with only `orders` can view but not edit.

## Known dependency

`auth.login` already gives named accounts without every permission the `partner` role.
But `verifyToken` falls back to "manager" for sessions with no stored role, and the UI
gates mostly by role. Verify this while building. The backend already enforces permissions. For the read-only
invoice view to behave, fix role reporting for named accounts:

- `manager` only if the account holds all permissions, otherwise `partner`;
- gate admin routes and buttons with `hasPermission(...)` rather than role alone.

Check that existing named admins with full permissions are unaffected.

## Left to the builder

- Component structure, file names, and the exact rate-limit numbers.
- Whether the invoice detail is a page or a large modal.
- PDF styling details within the layout above.
- Where in the admin the payment-details setting lives.
