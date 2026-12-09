import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useAdmin } from "../context/AdminContext";

// Product id -> buying price, for admin screens only (public queries never return cost).
// Undefined while loading or when the admin isn't allowed to see cost prices.
export function useBuyingPrices() {
    const { adminToken, hasPermission } = useAdmin();
    const allowed = ["products", "product_sets", "dashboard", "orders"].some((p) => hasPermission?.(p));
    return useQuery(api.products.buyingPrices, adminToken && allowed ? { adminToken } : "skip");
}
