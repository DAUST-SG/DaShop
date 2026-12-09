/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as checkout from "../checkout.js";
import type * as collections from "../collections.js";
import type * as crons from "../crons.js";
import type * as customerSessions from "../customerSessions.js";
import type * as files from "../files.js";
import type * as http from "../http.js";
import type * as invoiceMath from "../invoiceMath.js";
import type * as invoices from "../invoices.js";
import type * as media from "../media.js";
import type * as migrateImages from "../migrateImages.js";
import type * as naboopay from "../naboopay.js";
import type * as orders from "../orders.js";
import type * as pricing from "../pricing.js";
import type * as products from "../products.js";
import type * as referrals from "../referrals.js";
import type * as seedCollections from "../seedCollections.js";
import type * as settings from "../settings.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  checkout: typeof checkout;
  collections: typeof collections;
  crons: typeof crons;
  customerSessions: typeof customerSessions;
  files: typeof files;
  http: typeof http;
  invoiceMath: typeof invoiceMath;
  invoices: typeof invoices;
  media: typeof media;
  migrateImages: typeof migrateImages;
  naboopay: typeof naboopay;
  orders: typeof orders;
  pricing: typeof pricing;
  products: typeof products;
  referrals: typeof referrals;
  seedCollections: typeof seedCollections;
  settings: typeof settings;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
