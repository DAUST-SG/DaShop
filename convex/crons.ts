import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "expire stale pending-payment orders",
  { hours: 1 },
  internal.orders.expireStaleOrders
);

crons.interval(
  "close invoices past their end date",
  { hours: 1 },
  internal.invoices.closeExpiredInvoices
);

export default crons;
