import React, { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useCart } from "../context/CartContext.jsx";
import { Shield, ChevronLeft, Lock, Info, AlertCircle, Package, ChevronUp, Users } from "lucide-react";
import { formatPrice } from "../utils/format.js";
import Button from "../components/ui/Button";

import { useMutation, useAction, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useAuth } from "../context/AuthContext.jsx";
import { DELIVERY_LOCATIONS } from "../../convex/pricing";
import { usePageTitle } from "../hooks/usePageTitle.js";

const fmt = (n) => formatPrice(n);

// Same list the server checks against.
const locations = Object.entries(DELIVERY_LOCATIONS).map(([name, fee]) => ({ name, fee }));

export default function Checkout() {
  usePageTitle("Checkout");
  const { items, subtotal, totalSavings, logoFees } = useCart();
  const { session } = useAuth();
  const [loading, setLoading] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", location: "" });
  const [searchParams] = useSearchParams();
  const [error, setError] = useState(
    searchParams.get("error") === "payment_failed"
      ? "Your payment was not completed. Please try again."
      : ""
  );
  // Referral code state
  const [referralInput, setReferralInput] = useState("");
  const [appliedReferral, setAppliedReferral] = useState(null);
  const [referralError, setReferralError] = useState("");
  const [referralLoading, setReferralLoading] = useState(false);

  // Coupon state
  const [couponApplied, setCouponApplied] = useState(false);
  const [couponResult, setCouponResult] = useState(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState("");

  // Group order (invoice) code state
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupInput, setGroupInput] = useState("");
  const [groupOrder, setGroupOrder] = useState(null); // { code, entityName }
  const [groupError, setGroupError] = useState("");
  const [groupLoading, setGroupLoading] = useState(false);

  const navigate = useNavigate();
  const placeOrder = useAction(api.checkout.placeOrder);
  const checkGroupCode = useMutation(api.invoices.checkCode);
  const applyReferralCodeMutation = useMutation(api.referrals.applyReferralCode);
  const applyCouponMutation = useMutation(api.referrals.applyCoupon);

  // Fetch user's coupon if logged in
  const userCoupon = useQuery(
    api.referrals.getUserCoupon,
    session?.sessionToken ? { sessionToken: session.sessionToken } : "skip"
  );

  const deliveryFee = useMemo(() => {
    const loc = locations.find(l => l.name === form.location);
    return loc ? loc.fee : 0;
  }, [form.location]);

  const baseTotal = subtotal + deliveryFee + logoFees;
  const referralDiscount = appliedReferral?.discount || 0;
  const couponDiscount = couponResult?.discount || 0;
  const total = baseTotal - referralDiscount - couponDiscount;

  // Separate product sets and regular items
  const productSetItems = items.filter(item => item.isProductSet);
  const regularItems = items.filter(item => !item.isProductSet);

  const lines = useMemo(
    () =>
      items.map((it) => {
        // Prices and names are looked up on the server.
        const line = {
          productId: it.isProductSet ? it.productSetId : it.id,
          qty: it.qty,
        };
        if (it.selectedHoodieType) line.hoodieType = it.selectedHoodieType;
        if (it.isCropTop) line.isCropTop = true;
        if (it.selectedColor) line.color = it.selectedColor;
        if (it.selectedSize) line.size = it.selectedSize;
        if (it.selectedFrontLogo) line.frontLogo = it.selectedFrontLogo;
        if (it.selectedBackLogo) line.backLogo = it.selectedBackLogo;
        if (it.selectedSideLogo) line.sideLogo = it.selectedSideLogo;
        if (it.isProductSet) {
          line.isProductSet = true;
          if (it.products?.length) {
            line.setProducts = it.products.map((p) => {
              const sel = it.variantSelections?.[p.productId];
              const entry = { productName: p.productName || p.name || "Item", quantity: p.quantity || 1 };
              const color = sel?.color || p.selectedColor;
              const size = sel?.size || p.selectedSize;
              const frontLogo = sel?.frontLogo;
              const backLogo = sel?.backLogo;
              const sideLogo = sel?.sideLogo;
              if (color) entry.color = color;
              if (size) entry.size = size;
              if (frontLogo) entry.frontLogo = frontLogo;
              if (backLogo) entry.backLogo = backLogo;
              if (sideLogo) entry.sideLogo = sideLogo;
              return entry;
            });
          }
        }
        return line;
      }),
    [items]
  );

  const handleApplyGroupCode = async () => {
    const code = groupInput.trim().toUpperCase();
    if (!code) return;
    setGroupError("");
    setGroupLoading(true);
    try {
      const result = await checkGroupCode({ code });
      if (result?.error) {
        setGroupError(result.error);
        setGroupOrder(null);
      } else {
        setGroupOrder({ code, entityName: result.entityName });
        // Group orders are invoiced: no discounts apply.
        setAppliedReferral(null);
        setReferralInput("");
        setCouponApplied(false);
        setCouponResult(null);
      }
    } catch (err) {
      setGroupError(err.data || err.message || "Could not check this code.");
      setGroupOrder(null);
    } finally {
      setGroupLoading(false);
    }
  };

  const handleApplyReferral = async () => {
    if (!referralInput.trim()) return;
    setReferralError("");
    setReferralLoading(true);
    try {
      const result = await applyReferralCodeMutation({
        code: referralInput.trim().toUpperCase(),
        sessionToken: session.sessionToken,
        cartItems: items.map((it) => ({ name: it.name, price: it.price, qty: it.qty })),
      });
      setAppliedReferral({ ...result, code: referralInput.trim().toUpperCase() });
      setReferralError("");
    } catch (err) {
      setReferralError(err.data || err.message || "Invalid referral code.");
      setAppliedReferral(null);
    } finally {
      setReferralLoading(false);
    }
  };

  const handleApplyCoupon = async () => {
    if (!session?.sessionToken) return;
    setCouponError("");
    setCouponLoading(true);
    try {
      const result = await applyCouponMutation({
        sessionToken: session.sessionToken,
        cartItems: items.map((it) => ({ name: it.name, price: it.price, qty: it.qty })),
      });
      setCouponResult(result);
      setCouponApplied(true);
      setCouponError("");
    } catch (err) {
      setCouponError(err.message || "Could not apply coupon.");
      setCouponResult(null);
      setCouponApplied(false);
    } finally {
      setCouponLoading(false);
    }
  };

  if (items.length === 0) {
    return (
      <main className="max-w-7xl mx-auto px-4 py-32 text-center animate-in fade-in duration-700">
        <h1 className="text-[var(--text-3xl)] font-black text-brand-navy mb-4">No items to checkout</h1>
        <p className="text-gray-500 mb-8">Your shopping bag is currently empty.</p>
        <Link to="/shop">
          <Button variant="secondary">Go back to Shop</Button>
        </Link>
      </main>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    if (!form.name || !form.phone || !form.location) {
      setError("Please ensure all fields are completed before proceeding.");
      return;
    }

    if (loading) return;
    setLoading(true);
    try {
      // The server prices the cart, creates the order and the NabooPay payment.
      const { orderId, checkoutUrl, invoiced } = await placeOrder({
        customer: {
          name: form.name,
          phone: form.phone,
          location: form.location,
        },
        items: lines,
        ...(session?.sessionToken ? { sessionToken: session.sessionToken } : {}),
        ...(groupOrder ? { invoiceCode: groupOrder.code } : {}),
        ...(!groupOrder && appliedReferral ? { referralCode: appliedReferral.code || referralInput.trim().toUpperCase() } : {}),
        ...(!groupOrder && couponApplied ? { couponApplied: true } : {}),
      });

      if (invoiced) {
        navigate(`/order/success/${orderId}`);
        return;
      }
      window.location.href = checkoutUrl;
    } catch (err) {
      const msg = err.message || "";
      if (typeof err.data === "string") {
        // Validation message from the server (out of stock, invalid code, ...)
        setError(err.data);
      } else if (!navigator.onLine) {
        setError("You appear to be offline. Please check your internet connection and try again.");
      } else if (msg.includes("NABOOPAY_TOKEN") || msg.includes("not set") || msg.includes("environment") || msg.includes("API")) {
        setError("Online payment is temporarily unavailable. Please contact support.");
      } else if (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("WebSocket")) {
        setError("Connection to our servers failed. Please check your internet and try again.");
      } else if (msg.includes("checkout_url") || msg.includes("NabooPay")) {
        setError("Payment service is temporarily unavailable. Please try again in a few minutes.");
      } else {
        setError("Could not complete your order. Please try again or contact support.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-gray-50/50 min-h-screen pb-32 sm:pb-32 lg:pb-24 overflow-x-hidden">
      <div className="bg-white border-b border-gray-100 mb-8 sm:mb-12 lg:mb-20">
        <div className="max-w-7xl mx-auto px-4 py-4 sm:py-6 flex justify-between items-center">
          <Link to="/cart" className="flex items-center gap-2 text-gray-400 hover:text-brand-orange active:text-brand-orange text-[10px] font-black uppercase tracking-[0.2em] transition-colors">
            <ChevronLeft size={14} /> Back to Bag
          </Link>
          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400">
            <Lock size={12} className="text-green-500" /> Secure
          </div>
        </div>
      </div>

      <main className={`max-w-7xl mx-auto px-4 grid gap-12 sm:gap-16 lg:grid-cols-12 items-start lg:pb-0 transition-all duration-300 ${summaryOpen ? "pb-[550px]" : "pb-28"}`}>
        <div className="lg:col-span-7 animate-in slide-in-from-left-5 duration-700">
          <h1 className="text-3xl sm:text-[var(--text-4xl)] font-black text-brand-navy tracking-tighter mb-3 sm:mb-4">Complete Your Order</h1>
          <p className="text-gray-500 mb-8 sm:mb-12 text-base sm:text-lg">Enter your details to finalize your university essentials.</p>


          {error && (
            <div className="mb-8 sm:mb-10 p-4 sm:p-5 bg-red-50 border border-red-100 rounded-2xl flex items-center gap-3 sm:gap-4 text-red-700 text-xs sm:text-sm font-bold animate-in bounce-in duration-500">
              <AlertCircle size={20} className="flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={submit} className="space-y-6 sm:space-y-8">
            <div className="grid gap-6 sm:gap-8 sm:grid-cols-2">
              <div className="space-y-3">
                <label htmlFor="name" className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">Full Name</label>
                <input
                  id="name"
                  required
                  className="w-full h-14 sm:h-16 bg-white border border-gray-100 rounded-2xl px-5 sm:px-6 text-brand-navy font-bold text-sm sm:text-base focus:ring-4 focus:ring-brand-orange/5 focus:border-brand-orange outline-none transition-all shadow-sm"
                  placeholder="e.g. Moussa Diop"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>

              <div className="space-y-3">
                <label htmlFor="phone" className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">Phone Number</label>
                <input
                  id="phone"
                  required
                  className="w-full h-14 sm:h-16 bg-white border border-gray-100 rounded-2xl px-5 sm:px-6 text-brand-navy font-bold text-sm sm:text-base focus:ring-4 focus:ring-brand-orange/5 focus:border-brand-orange outline-none transition-all shadow-sm"
                  placeholder="e.g. +221 77 123 45 67"
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
                <p className="text-[10px] text-gray-500 ml-1 italic font-medium">Country code will be added if not included</p>
              </div>
            </div>

            <div className="space-y-3">
              <label htmlFor="location" className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] ml-1">Delivery Location</label>
              <div className="relative">
                <select
                  id="location"
                  required
                  className="w-full h-14 sm:h-16 bg-white border border-gray-100 rounded-2xl px-5 sm:px-6 text-brand-navy font-bold text-sm sm:text-base focus:ring-4 focus:ring-brand-orange/5 focus:border-brand-orange outline-none appearance-none transition-all cursor-pointer shadow-sm"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                >
                  <option value="">Select delivery location</option>
                  {locations.map(loc => (
                    <option key={loc.name} value={loc.name}>
                      {loc.name} {loc.fee > 0 ? `(+${fmt(loc.fee)})` : loc.name === "DAUST Campus" ? "(Free)" : ""}
                    </option>
                  ))}
                </select>
                <div className="absolute right-5 sm:right-6 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                  <ChevronLeft className="rotate-[-90deg]" size={18} />
                </div>
              </div>
              {form.location && form.location !== "DAUST Campus" && form.location !== "Other Location (Calculated on arrival)" && (
                <p className="text-[10px] text-gray-500 ml-1 italic font-medium">Delivery fee to {form.location}: {fmt(deliveryFee)}</p>
              )}
              {form.location === "Other Location (Calculated on arrival)" && (
                <p className="text-[10px] text-brand-orange ml-1 italic font-bold">A staff member will contact you to confirm the delivery fee for your specific location prior to dispatch.</p>
              )}
            </div>

            {/* Group order code */}
            <div className="border border-gray-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <button
                type="button"
                onClick={() => setGroupOpen((o) => !o)}
                aria-expanded={groupOpen}
                className="w-full flex items-center justify-between text-sm font-black text-brand-navy uppercase tracking-wider transition-all"
              >
                <span className="flex items-center gap-2"><Users size={16} className="text-brand-orange" /> Group order code</span>
                <ChevronUp size={16} className={`text-gray-400 transition-all ${groupOpen ? "" : "rotate-180"}`} />
              </button>
              {groupOrder ? (
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-center justify-between">
                  <p className="text-xs font-black text-green-800">Ordering as part of {groupOrder.entityName}. Nothing to pay now.</p>
                  <button type="button" onClick={() => { setGroupOrder(null); setGroupInput(""); }} className="text-xs font-bold text-gray-400 hover:text-red-500 transition-all">Remove</button>
                </div>
              ) : groupOpen && (
                <div className="flex gap-3">
                  <input
                    type="text"
                    value={groupInput}
                    onChange={(e) => setGroupInput(e.target.value)}
                    placeholder="Enter group code"
                    className="flex-1 h-12 bg-white border border-gray-100 rounded-xl px-4 text-brand-navy font-bold text-sm uppercase focus:ring-2 focus:ring-brand-orange/10 focus:border-brand-orange outline-none transition-all"
                  />
                  <Button type="button" onClick={handleApplyGroupCode} loading={groupLoading} className="h-12 px-5 !text-xs !rounded-xl">
                    Apply
                  </Button>
                </div>
              )}
              {groupError && !groupOrder && <p className="text-xs text-red-500 font-bold">{groupError}</p>}
            </div>

            {!groupOrder && (<>
            {/* Referral Code */}
            <div className="border border-gray-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-sm font-black text-brand-navy uppercase tracking-wider">Referral Code</h3>
              {couponApplied ? (
                <div className="bg-gray-50 rounded-xl p-4">
                  <p className="text-xs text-gray-500 font-medium">Referral codes cannot be combined with a coupon.</p>
                </div>
              ) : !session ? (
                <div className="flex items-center justify-between bg-gray-50 rounded-xl p-4">
                  <p className="text-xs text-gray-500 font-medium">Have a referral code? Sign in to use it.</p>
                  <Link to="/login" state={{ from: { pathname: "/checkout" } }} className="text-xs font-black text-brand-orange hover:underline">
                    Sign in
                  </Link>
                </div>
              ) : appliedReferral ? (
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-black text-green-800">Code applied: {referralInput.toUpperCase()}</p>
                    <p className="text-[10px] text-green-600 mt-0.5">You save {fmt(referralDiscount)} (7% off eligible items)</p>
                  </div>
                  <button type="button" onClick={() => { setAppliedReferral(null); setReferralInput(""); }} className="text-xs font-bold text-gray-400 hover:text-red-500 transition-colors">Remove</button>
                </div>
              ) : (
                <div className="flex gap-3">
                  <input
                    type="text"
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value)}
                    placeholder="Enter referral code"
                    className="flex-1 h-12 bg-white border border-gray-100 rounded-xl px-4 text-brand-navy font-bold text-sm focus:ring-2 focus:ring-brand-orange/10 focus:border-brand-orange outline-none transition-all"
                  />
                  <Button type="button" onClick={handleApplyReferral} loading={referralLoading} className="h-12 px-5 !text-xs !rounded-xl">
                    Apply
                  </Button>
                </div>
              )}
              {referralError && <p className="text-xs text-red-500 font-bold">{referralError}</p>}
            </div>

            {/* Coupon — hidden when referral is applied */}
            {session && userCoupon?.hasActiveCoupon && !couponApplied && !appliedReferral && (
              <div className="border border-green-200 bg-green-50 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-green-800 uppercase tracking-wider">Referral Coupon Available</h3>
                    <p className="text-xs text-green-600 mt-1">You have a {userCoupon.coupon_percent}% coupon from referrals!</p>
                  </div>
                  <Button type="button" onClick={handleApplyCoupon} loading={couponLoading} className="h-10 px-5 !text-xs !rounded-xl">
                    Use Coupon
                  </Button>
                </div>
                {couponError && <p className="text-xs text-red-500 font-bold">{couponError}</p>}
              </div>
            )}
            {couponApplied && couponResult && (
              <div className="border border-green-200 bg-green-50 rounded-2xl p-5 sm:p-6 flex items-center justify-between">
                <div>
                  <p className="text-xs font-black text-green-800">Coupon applied: {couponResult.coupon_percent}% off</p>
                  <p className="text-[10px] text-green-600 mt-0.5">You save {fmt(couponDiscount)} on eligible items</p>
                </div>
                <button type="button" onClick={() => { setCouponApplied(false); setCouponResult(null); }} className="text-xs font-bold text-gray-400 hover:text-red-500 transition-colors">Remove</button>
              </div>
            )}
            </>)}

            {groupOrder ? (
            <div className="bg-blue-50 border border-blue-100 rounded-2xl p-5 sm:p-6 flex gap-3">
              <Info size={18} className="text-blue-500 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-blue-700 leading-relaxed font-medium">
                This order will be added to {groupOrder.entityName}'s group invoice. No online payment is needed.
              </p>
            </div>
            ) : (
            <div className="border border-gray-200 rounded-2xl p-5 sm:p-6 space-y-5 sm:space-y-6">
              <h3 className="text-base sm:text-lg font-black text-brand-navy tracking-tight">Payment Method</h3>

              <div className="flex flex-col items-center justify-center p-5 sm:p-6 rounded-xl border-2 border-brand-orange bg-brand-orange/5">
                <Shield size={24} className="text-brand-orange" />
                <span className="font-bold mt-2 text-brand-navy text-sm sm:text-base">Online Payment</span>
                <p className="text-[10px] text-gray-500 mt-1 uppercase tracking-widest">Wave, Orange Money</p>
              </div>

              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 sm:p-4 flex gap-3">
                <Info size={18} className="text-blue-500 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-blue-700 leading-relaxed font-medium">
                  You will be redirected to NabooPay's secure portal to complete your payment using Wave or Orange Money.
                </p>
              </div>
            </div>
            )}

            <div className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-8 border border-gray-100 shadow-sm mt-8 sm:mt-12 space-y-6">
              <div className="flex items-center gap-3 sm:gap-4 text-brand-navy">
                <Shield size={20} className="sm:w-[22px] sm:h-[22px] text-green-500 flex-shrink-0" />
                <div>
                  <p className="font-black text-xs sm:text-sm uppercase tracking-wider">Campus Purchase Guarantee</p>
                  <p className="text-[11px] sm:text-xs text-gray-500 mt-1">Direct from the University Shop. Verified & Secured.</p>
                </div>
              </div>
            </div>

            <Button
              type="submit"
              loading={loading}
              className="w-full h-16 sm:h-20 rounded-2xl sm:rounded-[1.5rem] !text-base sm:!text-lg shadow-2xl shadow-brand-orange/20 mt-6 sm:mt-8 font-bold active:scale-[0.98]"
            >
              {groupOrder ? "Place group order" : "Proceed to Payment"}
            </Button>
          </form>
        </div>

        <aside className="lg:col-span-5 h-fit animate-in slide-in-from-right-5 duration-700 delay-100 fixed lg:relative bottom-0 left-0 right-0 lg:bottom-auto z-50">
          <div className="bg-brand-navy rounded-t-3xl lg:rounded-[2.5rem] text-white shadow-2xl shadow-brand-navy/40 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-3xl -mr-32 -mt-32" />

            {/* Mobile toggle bar */}
            <div className="lg:hidden flex items-center justify-between px-5 py-4 relative z-10">
              <button
                onClick={() => setSummaryOpen(s => !s)}
                className="flex items-center gap-2 flex-1"
                aria-expanded={summaryOpen}
                aria-label={summaryOpen ? "Collapse order summary" : "Expand order summary"}
              >
                <ChevronUp
                  size={20}
                  className={`text-brand-orange transition-transform duration-300 ${summaryOpen ? "" : "rotate-180"}`}
                />
                <span className="font-black text-sm">Order Summary</span>
              </button>
              <div className="text-right">
                <p className="text-[10px] font-black uppercase tracking-widest text-brand-orange">Total</p>
                <p className="text-lg font-black">{fmt(total)}</p>
              </div>
            </div>

            {/* Collapsible body */}
            <div className={`${summaryOpen ? "block" : "hidden"} lg:block p-6 sm:p-8 lg:p-10 pt-0 lg:pt-10 overflow-y-auto max-h-[calc(85vh-64px)] lg:max-h-none relative z-10`}>
              <h2 className="text-lg sm:text-xl font-black tracking-tight mb-6 sm:mb-8 hidden lg:block">Review Selection</h2>

              {/* Product Sets Section */}
              {productSetItems.length > 0 && (
                <div className="mb-6 pb-6 border-b border-white/10">
                  <div className="flex items-center gap-2 mb-4">
                    <Package size={16} className="text-brand-orange" />
                    <span className="text-xs font-black uppercase tracking-widest text-brand-orange">Special Bundles</span>
                  </div>
                  <ul className="space-y-4">
                    {productSetItems.map((it) => (
                      <li key={`${it.id}-${it.productSetId}`} className="flex items-center gap-3 group">
                        <div className="w-12 h-12 rounded-lg overflow-hidden flex-shrink-0 bg-white/10">
                          {it.image ? (
                            <img src={it.image} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full grid grid-cols-2 gap-0.5 p-1">
                              {it.products?.slice(0, 4).map((p, idx) => (
                                <div key={idx} className="rounded bg-white/20">
                                  {p.productImage && <img src={p.productImage} alt="" className="w-full h-full object-cover" />}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-xs truncate">{it.name}</p>
                          <p className="text-[10px] font-bold text-brand-cream/40 uppercase tracking-widest mt-0.5">
                            QTY: {it.qty}
                          </p>
                          <div className="mt-1 space-y-0.5">
                            {it.products?.map((p, idx) => {
                              const sel = it.variantSelections?.[p.productId];
                              const color = sel?.color || p.selectedColor;
                              const size = sel?.size || p.selectedSize;
                              return (
                                <p key={idx} className="text-[9px] font-bold text-brand-cream/60 tracking-widest leading-tight">
                                  {p.quantity}x {p.productName}
                                  {color ? ` · ${color}` : ""}
                                  {size ? ` · ${size}` : ""}
                                  {sel?.frontLogo ? ` · Front: ${sel.frontLogo}` : ""}
                                  {sel?.backLogo ? ` · Back: ${sel.backLogo}` : ""}
                                  {sel?.sideLogo ? ` · Side: ${sel.sideLogo}` : ""}
                                </p>
                              );
                            })}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="font-black text-xs">{fmt(it.price * it.qty)}</span>
                          {it.savings > 0 && (
                            <p className="text-[8px] text-green-400 font-bold">Save {fmt(it.savings)}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Regular Items Section */}
              {regularItems.length > 0 && (
                <div className={productSetItems.length > 0 ? "pt-2" : ""}>
                  {productSetItems.length > 0 && (
                    <div className="flex items-center gap-2 mb-4">
                      <span className="text-xs font-black uppercase tracking-widest text-gray-400">Individual Items</span>
                    </div>
                  )}
                  <ul className="space-y-4 max-h-[200px] overflow-y-auto pr-2">
                    {regularItems.map((it) => (
                      <li key={`${it.id}-${it.selectedSize}-${it.selectedFrontLogo}-${it.selectedBackLogo}`} className="flex items-center gap-3 group">
                        <div className="w-12 h-12 rounded-lg overflow-hidden flex-shrink-0 bg-white/10">
                          <img src={it.image} alt="" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-xs truncate">{it.name}</p>
                          <p className="text-[10px] font-bold text-brand-cream/40 uppercase tracking-widest mt-0.5">
                            QTY: {it.qty}
                            {it.selectedFrontLogo ? ` • Front: ${it.selectedFrontLogo}` : ""}
                            {it.selectedBackLogo ? ` • Back: ${it.selectedBackLogo}` : ""}
                            {it.selectedSize ? ` • ${it.selectedSize}` : ""}
                          </p>
                        </div>
                        <span className="font-black text-xs">{fmt(it.price * it.qty)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-3 sm:space-y-4 text-xs sm:text-sm font-medium border-t border-white/10 pt-5 sm:pt-6 mt-5 sm:mt-6">
                <div className="flex justify-between items-center text-brand-cream/60">
                  <span>Subtotal</span>
                  <span>{fmt(subtotal)}</span>
                </div>
                {totalSavings > 0 && (
                  <div className="flex justify-between items-center text-green-400">
                    <span>Bundle Savings</span>
                    <span>-{fmt(totalSavings)}</span>
                  </div>
                )}
                {logoFees > 0 && (
                  <div className="flex justify-between items-center text-brand-cream/60">
                    <span>Additional Logo Fees</span>
                    <span>{fmt(logoFees)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center text-brand-cream/60">
                  <span>Shipping</span>
                  <span className="text-brand-orange uppercase text-[10px] font-black tracking-widest">Free</span>
                </div>
                {referralDiscount > 0 && (
                  <div className="flex justify-between items-center text-green-400 font-black">
                    <span>Referral Discount (7%)</span>
                    <span>-{fmt(referralDiscount)}</span>
                  </div>
                )}
                {couponDiscount > 0 && (
                  <div className="flex justify-between items-center text-green-400 font-black">
                    <span>Coupon ({couponResult?.coupon_percent}%)</span>
                    <span>-{fmt(couponDiscount)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center text-lg sm:text-xl font-black pt-3 sm:pt-4">
                  <span>Final Total</span>
                  <span className="text-brand-orange">{fmt(total)}</span>
                </div>
              </div>

              <div className="bg-white/5 rounded-2xl p-4 sm:p-6 flex flex-col items-center gap-3 sm:gap-4 border border-white/5 mt-6 sm:mt-8 lg:block hidden">
                <div className="flex items-center gap-2 text-brand-cream/40 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest">
                  <Lock size={12} /> Encrypted Transaction
                </div>
                <p className="text-[10px] text-center text-brand-cream/30 italic">Proceeding confirms your order for processing at the DAUST Student Services Center.</p>
              </div>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
