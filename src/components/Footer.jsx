import React from "react";
import { Link } from "react-router-dom";
import { Instagram } from "lucide-react";
import logo from "../assets/logo.png";

const SHOP_LINKS = [
  { label: "All Products", to: "/shop" },
  { label: "New Arrivals", to: "/shop?sort=newest" },
];

const COMPANY_LINKS = [
  { label: "About Us", to: "/about" },
];

const SUPPORT_LINKS = [
  { label: "My Account", to: "/account" },
  { label: "Message us on Instagram", href: "https://www.instagram.com/life_at_daust/", external: true },
];

function TikTokIcon({ size = 18, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48z" />
    </svg>
  );
}

const SOCIALS = [
  { Icon: Instagram, label: "Instagram", href: "https://www.instagram.com/life_at_daust/" },
  { Icon: TikTokIcon, label: "TikTok", href: "https://www.tiktok.com/@life_at_daust" },
];

function FooterLink({ label, to, href, external }) {
  const cls = "text-white/45 hover:text-white text-sm font-[500] transition-colors duration-300";
  return (
    <li>
      {to ? (
        <Link to={to} className={cls}>{label}</Link>
      ) : (
        <a href={href} className={cls} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{label}</a>
      )}
    </li>
  );
}

function FooterColumn({ title, links }) {
  return (
    <div>
      <h4 className="text-[11px] font-[800] text-white tracking-[0.15em] mb-6">
        {title}
      </h4>
      <ul className="space-y-3">
        {links.map(l => <FooterLink key={l.label} {...l} />)}
      </ul>
    </div>
  );
}

export default function Footer() {
  return (
    <footer className="bg-brand-navy text-white relative overflow-hidden">
      {/* Top orange accent line */}
      <div className="h-px bg-gradient-to-r from-transparent via-brand-orange/50 to-transparent" />

      {/* Subtle glow */}
      <div className="absolute bottom-0 right-0 w-96 h-96 bg-brand-orange/5 rounded-full blur-[140px] pointer-events-none" />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* Brand header row */}
        <div className="py-8 sm:py-10 border-b border-white/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <img src={logo} alt="Life at DAUST" className="h-16 sm:h-20 w-auto object-contain flex-shrink-0" />
          </div>
          <p className="text-white/35 text-sm leading-relaxed max-w-xs">
            Campus apparel and essentials made for and by the DAUST community.
          </p>
        </div>

        {/* Links grid */}
        <div className="py-8 sm:py-10 grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-8">
          <FooterColumn title="Shop" links={SHOP_LINKS} />
          <FooterColumn title="Information" links={COMPANY_LINKS} />
          <FooterColumn title="Support" links={SUPPORT_LINKS} />

          {/* Social column */}
          <div>
            <h4 className="text-[11px] font-[800] text-white tracking-[0.15em] mb-6">
              Connect
            </h4>
            <div className="flex gap-2.5">
              {SOCIALS.map((social) => (
                <a
                  key={social.label}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                  className="w-10 h-10 rounded-xl bg-white/5 hover:bg-brand-orange/15 hover:text-brand-orange text-white/40 flex items-center justify-center transition-all duration-300 group"
                >
                  <social.Icon size={18} className="group-hover:scale-110 transition-transform" />
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="py-5 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-white/30 text-xs font-medium">
            &copy; {new Date().getFullYear()} Life at DAUST Store. Handcrafted with pride in Dakar.
          </p>
        </div>
      </div>
    </footer>
  );
}
