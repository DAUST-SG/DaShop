import React, { useRef, useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { ArrowRight, ChevronLeft, ChevronRight, Zap } from "lucide-react";
import Hero from "../components/Hero.jsx";
import Newsletter from "../components/Newsletter.jsx";
import ProductCard from "../components/ProductCard.jsx";
import Skeleton from "../components/ui/Skeleton.jsx";
import Button from "../components/ui/Button.jsx";
import { usePageTitle } from "../hooks/usePageTitle.js";

/* ─── Data ─────────────────────────────────────────────────── */


const STRIP_ITEMS = [
  "New Drops",
  "Campus Delivery",
  "Premium Quality",
  "Daustian Pride",
  "Limited Edition",
  "Student Designed",
  "Made for DAUST",
];


/* ─── Helpers ────────────────────────────────────────────────── */

/** IntersectionObserver–based reveal for a single element */
function useReveal(threshold = 0.12) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { el.classList.add("revealed"); obs.disconnect(); } },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return ref;
}

/* ─── Sub-components ─────────────────────────────────────────── */

function AnnouncementStrip() {
  const items = [...STRIP_ITEMS, ...STRIP_ITEMS]; // double for seamless loop
  return (
    <div className="bg-brand-orange overflow-hidden py-3.5 select-none">
      <div className="flex animate-marquee" style={{ width: "max-content" }}>
        {items.map((item, i) => (
          <span key={i} className="flex items-center gap-2 mx-6 text-white text-[11px] font-[800] uppercase tracking-[0.18em] whitespace-nowrap">
            <Zap size={11} className="fill-current opacity-80" />
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

function CollectionCard({ collection, index }) {
  return (
    <Link
      to={`/collections/${collection.slug}`}
      className="group relative rounded-2xl overflow-hidden bg-gray-100 block"
    >
      <div className="aspect-[3/4] overflow-hidden">
        <img
          src={
            collection.image ||
            `https://images.unsplash.com/photo-1523381210434-271e8be1f52b?w=640&q=80`
          }
          alt={collection.name}
          className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-108"
          loading="lazy"
        />
      </div>
      {/* Gradient overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent transition-opacity duration-300" />
      {/* Number badge */}
      <div className="absolute top-4 left-4 bg-white/10 backdrop-blur-sm border border-white/20 rounded-full px-2.5 py-1 text-white text-[10px] font-[900] tracking-widest">
        0{index + 1}
      </div>
      {/* Text */}
      <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
        <h3 className="text-white text-lg sm:text-xl font-[900] tracking-tight mb-1.5 group-hover:text-brand-orange transition-colors duration-300">
          {collection.name}
        </h3>
        <span className="inline-flex items-center gap-1.5 text-white/55 text-[10px] font-[800] uppercase tracking-[0.15em] group-hover:text-white/80 transition-colors duration-300">
          Shop now
          <ArrowRight size={11} className="group-hover:translate-x-1 transition-transform duration-300" />
        </span>
      </div>
    </Link>
  );
}

function CollectionSkeleton() {
  return (
    <div className="rounded-2xl overflow-hidden aspect-[3/4] bg-gray-100">
      <Skeleton className="w-full h-full" />
    </div>
  );
}


function TestimonialCard({ t }) {
  const initials = t.name.split(" ").map(w => w[0]).join("");
  return (
    <div className="flex-shrink-0 w-[300px] sm:w-[340px] bg-white rounded-2xl p-6 border border-gray-100 shadow-sm mx-2.5 flex flex-col">
      <Quote size={18} className="text-brand-orange/25 mb-3" />
      <p className="text-gray-600 text-sm leading-relaxed flex-1">{t.text}</p>
      <div className="flex items-center gap-3 mt-5 pt-4 border-t border-gray-50">
        <div className="w-9 h-9 rounded-full bg-brand-navy text-white flex items-center justify-center text-xs font-[800] flex-shrink-0">
          {initials}
        </div>
        <div>
          <p className="text-sm font-[800] text-brand-navy leading-tight">{t.name}</p>
          <p className="text-xs text-gray-400 mt-0.5">{t.role}</p>
        </div>
      </div>
    </div>
  );
}

/* ─── Main Component ─────────────────────────────────────────── */

export default function Home() {
  usePageTitle();
  const collections = useQuery(api.collections.list);
  const scrollRef = useRef(null);
  const rawProducts = useQuery(api.products.list);
  const products = useMemo(() => (rawProducts || []).filter(p => p.isActive !== false), [rawProducts]);
  const heroMedia = useQuery(api.settings.getHeroMedia) || [];
  const reelVideos = useQuery(api.settings.getReelVideos) || [];
  const [heroIdx, setHeroIdx] = useState(0);
  const advanceHero = () => setHeroIdx(i => (i + 1) % heroMedia.length);

  // For image slides use a 5s timer; for video slides wait for onEnded
  useEffect(() => {
    if (heroMedia.length <= 1) return;
    const currentSlide = heroMedia[heroIdx];
    if (currentSlide?.type === "video") return; // video advances via onEnded
    const timer = setTimeout(advanceHero, 5000);
    return () => clearTimeout(timer);
  }, [heroIdx, heroMedia.length]);

  const currentSlide = heroMedia.length > 0 ? heroMedia[heroIdx] : null;

  const featuredProduct = useMemo(() => {
    if (products.length === 0) return null;
    return products.find(p => p.category === "Hoodies") ||
      products[0] || null;
  }, [products]);

  const trendingProducts = useMemo(() => {
    return [...products].sort((a, b) => (b._creationTime ?? 0) - (a._creationTime ?? 0)).slice(0, 8);
  }, [products]);

  const collectionsRef = useReveal(0.08);
  const trendingRef = useReveal(0.08);

  const scroll = (dir) => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollBy({ left: dir === "left" ? -320 : 320, behavior: "smooth" });
  };

  return (
    <div className="w-full overflow-x-hidden">

      {/* 1 ── HERO ── */}
      <Hero
        title="Welcome to the Life at DAUST Store"
        subtitle="Campus apparel and essentials designed by students, made for the DAUST community."
        cta="Shop Collection"
        image={currentSlide?.type === "image" ? currentSlide.url : (!currentSlide ? "/assets/DaustianShoot/Homepage.jpg" : undefined)}
        video={currentSlide?.type === "video" ? currentSlide.url : undefined}
        onVideoEnded={heroMedia.length > 1 ? advanceHero : undefined}
        to="/shop"
      />

      {/* 2 ── ANNOUNCEMENT STRIP ── */}
      <AnnouncementStrip />

      {/* 3 ── FEATURED COLLECTIONS ── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28">
        <div ref={collectionsRef} className="section-reveal">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-10 sm:mb-14 gap-4">
            <div>
              <h2 className="text-[var(--text-4xl)] font-[900] text-brand-navy tracking-tight mb-3">
                Featured Collections
              </h2>
              <p className="text-gray-400 text-base max-w-md">
                Curated categories that define the DAUST experience.
              </p>
            </div>
            <Link
              to="/shop"
              className="text-brand-orange font-[800] uppercase tracking-[0.12em] text-[11px] hover:underline flex items-center gap-2 group shrink-0"
            >
              View All <ArrowRight size={13} className="group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
            {collections === undefined ? (
              Array.from({ length: 4 }).map((_, i) => <CollectionSkeleton key={i} />)
            ) : collections.length > 0 ? (
              collections.slice(0, 4).map((c, i) => (
                <CollectionCard key={c.slug || i} collection={c} index={i} />
              ))
            ) : products && products.length > 0 ? (
              ["Hoodies", "T-Shirts", "Quarter Zip", "Shorts"].map((cat, i) => {
                const p = products.find(p => p.category === cat);
                return p ? (
                  <CollectionCard
                    key={cat}
                    collection={{ slug: `/shop?category=${cat}`, name: cat, image: p.image }}
                    index={i}
                  />
                ) : null;
              })
            ) : (
              Array.from({ length: 4 }).map((_, i) => <CollectionSkeleton key={i} />)
            )}
          </div>
        </div>
      </section>

      {/* 4 ── CAMPUS REELS ── */}
      {reelVideos.length > 0 && (
        <section className="bg-brand-navy pt-20 sm:pt-28 pb-12 overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-10 sm:mb-14 gap-4">
              <div>
                <span className="inline-block text-brand-orange text-[11px] font-[900] uppercase tracking-[0.22em] mb-3 px-3 py-1.5 bg-brand-orange/10 rounded-full">
                  Campus Life
                </span>
                <h2 className="text-[var(--text-4xl)] font-[900] text-white tracking-tight">
                  Life at DAUST
                </h2>
                <p className="text-white/40 text-base mt-2 max-w-md">
                  Real moments. Real students. Real DAUST.
                </p>
              </div>
            </div>

            <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-4 -mx-4 px-4 sm:mx-0 sm:px-0">
              {reelVideos.map((url, i) => (
                <div
                  key={i}
                  className="flex-shrink-0 w-[180px] sm:w-[210px] aspect-[9/16] rounded-2xl overflow-hidden bg-white/5 group relative shadow-2xl shadow-black/40"
                >
                  <video
                    src={url}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 5 ── PRODUCT SPOTLIGHT ── */}
      {featuredProduct && (
        <section className="bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20 items-center">

              {/* Image */}
              <div className="relative">
                <div className="aspect-[4/5] rounded-2xl overflow-hidden bg-gray-50 shadow-2xl shadow-brand-navy/10">
                  <img
                    src={featuredProduct.image}
                    alt={featuredProduct.name}
                    className="w-full h-full object-cover hover:scale-105 transition-transform duration-700"
                  />
                </div>
                {/* Accent blobs */}
                <div className="absolute -bottom-8 -right-8 w-40 h-40 bg-brand-orange/12 rounded-full blur-[70px]" />
                <div className="absolute -top-8 -left-8 w-32 h-32 bg-brand-navy/8 rounded-full blur-[60px]" />
              </div>

              {/* Copy */}
              <div>
                <span className="inline-block text-brand-orange text-[11px] font-[900] uppercase tracking-[0.22em] mb-4 px-3 py-1.5 bg-brand-orange/8 rounded-full">
                  Featured Product
                </span>
                <h2 className="text-[var(--text-4xl)] font-[900] text-brand-navy tracking-tight mb-4 leading-[1.05]">
                  {featuredProduct.name}
                </h2>
                <p className="text-gray-500 text-base leading-relaxed mb-6 max-w-md">
                  {featuredProduct.description}
                </p>

                <Link to={`/product/${featuredProduct._id || featuredProduct.id}`}>
                  <Button variant="primary" size="lg" className="rounded-full group gap-2.5 pr-5">
                    Shop Now
                    <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 6 ── TRENDING NOW ── */}
      <section className="bg-brand-cream pt-14 sm:pt-20 pb-20 sm:pb-28">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div ref={trendingRef} className="section-reveal">
            <div className="flex items-end justify-between mb-10 sm:mb-14">
              <div>
                <h2 className="text-[var(--text-4xl)] font-[900] text-brand-navy tracking-tight mb-3">
                  Latest Drops
                </h2>
                <p className="text-gray-400 text-base max-w-md">
                  The newest pieces in the store.
                </p>
              </div>
              <div className="hidden sm:flex items-center gap-2">
                <button
                  onClick={() => scroll("left")}
                  className="w-10 h-10 rounded-full border border-gray-200 bg-white flex items-center justify-center hover:bg-gray-50 hover:border-gray-300 transition-all"
                  aria-label="Scroll left"
                >
                  <ChevronLeft size={17} />
                </button>
                <button
                  onClick={() => scroll("right")}
                  className="w-10 h-10 rounded-full border border-gray-200 bg-white flex items-center justify-center hover:bg-gray-50 hover:border-gray-300 transition-all"
                  aria-label="Scroll right"
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </div>

            <div
              ref={scrollRef}
              className="flex gap-4 overflow-x-auto scrollbar-hide pb-4 snap-x snap-mandatory -mx-4 px-4 sm:mx-0 sm:px-0"
            >
              {trendingProducts.map(product => (
                <div
                  key={product._id}
                  className="min-w-[260px] sm:min-w-[280px] max-w-[280px] snap-start flex-shrink-0"
                >
                  <ProductCard product={product} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 8 ── NEWSLETTER ── */}
      <Newsletter />
    </div>
  );
}
