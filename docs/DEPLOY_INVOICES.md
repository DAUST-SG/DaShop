# Deploy checklist: group invoices

For a local Claude (or the owner) with Convex and Vercel access. Do the steps in order.

1. Check the branch is merged/checked out and `npx vitest run`, `npm run lint`, `npm run build` pass.
2. Deploy the backend to production: `npx convex deploy`.
3. **Immediately** after, before anyone logs in again, run `auth:grantInvoicesToFullAdmins` on production: `npx convex run auth:grantInvoicesToFullAdmins --prod` (if the flag is rejected, run it from the Convex dashboard: Functions, `auth:grantInvoicesToFullAdmins`, Run, on the production deployment). Until then full named admins show as partner and cannot see invoices. Safe to run twice.
3b. After the deploy, every admin must log out and back in: sessions created before the deploy lack the new `invoices` permission.
4. Confirm the Vercel build uses Node 22 or newer (Project Settings, General, Node.js Version); `convex` 1.51.x requires it. Then deploy the frontend.
5. In Admin, Invoices, set the "Invoice payment details" text (Wave / Orange Money numbers). It prints on every invoice PDF.
6. Manual run-through (use a preview deployment first):
   - Create an invoice for a test entity and copy the code.
   - Place 2 orders at checkout with the code (nothing to pay, status Invoiced); confirm referral/coupon fields are hidden.
   - Try an invalid code; repeat until the hourly limit message appears (50 failures), and note it clears after an hour.
   - Close the invoice; confirm the code is refused. Reopen it.
   - Add a discount and a percent fee; check the live revenue/cost/profit panel.
   - Download the PDF: totals match the screen, "DRAFT" watermark while open, no odd characters in amounts.
   - Confirm linked orders cannot be moved to Processing/Shipped/Delivered before payment.
   - Mark paid; orders become Paid, PDF shows PAID, dashboard revenue/profit include the invoice.
   - Log in as a user with only `orders`: can view invoices and PDF, cannot edit anything.
   - Cancel a second test invoice; code orders become Cancelled.
