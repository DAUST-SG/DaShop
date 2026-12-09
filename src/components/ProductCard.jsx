import React, { useState } from "react";
import { ShoppingCart, Eye } from "lucide-react";
import { Link } from "react-router-dom";
import { useCart } from "../context/CartContext.jsx";
import { formatPrice } from "../utils/format.js";
import Button from "./ui/Button";

export default function ProductCard({ product }) {
  const { addItem, showToast } = useCart();
  const [isHovered, setIsHovered] = useState(false);

  if (!product) return null;

  // If product has multiple images, show the second on hover
  const displayImage = isHovered && product.images?.length > 1
    ? product.images[1]
    : product.image;

  const productId = product._id;
  const isSoldOut = product.stock === 0;
  const isOnSale = product.salePrice != null && product.salePrice < product.price;
  const effectivePrice = isOnSale ? product.salePrice : product.price;

  // Check if product requires specifications
  const needsSpecifications =
    (product.colors && product.colors.length > 0) ||
    (product.sizes && product.sizes.length > 0) ||
    (product.logos && product.logos.length > 0) ||
    (product.hoodieTypes && product.hoodieTypes.length > 0) ||
    product.hasCropTopOption;

  const handleAddToCart = (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (needsSpecifications) {
      // Redirect to product details to select specifications
      window.location.href = `/product/${productId}`;
    } else {
      // Add directly to cart
      addItem(product, 1);
      showToast(`${product.name} added to bag!`);
    }
  };

  return (
    <div
      className={`product-card group relative bg-white rounded-xl overflow-hidden premium-shadow transition-all duration-500 ${isSoldOut ? 'opacity-75' : ''}`}
      onMouseEnter={() => !isSoldOut && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Image Container */}
      <div className="relative aspect-[3/4] overflow-hidden bg-gray-100">
        <Link to={`/product/${productId}`} className="block w-full h-full">
          <img
            className={`w-full h-full object-cover transition-transform duration-700 ease-out ${isHovered ? 'scale-110' : 'scale-100'}`}
            src={displayImage}
            alt={product.name}
            loading="lazy"
          />
        </Link>


        {/* Badge */}
        {(product.badge || isSoldOut || isOnSale) && (
          <div className="absolute top-4 left-4 z-10 flex flex-col gap-2">
            {isSoldOut ? (
              <span className="bg-red-500 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-widest shadow-sm">
                Sold Out
              </span>
            ) : (
              <>
                {isOnSale && (
                  <span className="bg-red-500 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-widest shadow-sm">
                    Solde
                  </span>
                )}
                {product.badge && (
                  <span className="bg-brand-orange text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-widest shadow-sm">
                    {product.badge}
                  </span>
                )}
              </>
            )}
          </div>
        )}
        {/* Quick Add Overlay (Desktop) */}
        {!isSoldOut && (
          <div className={`absolute inset-x-0 bottom-0 p-4 transition-all duration-300 translate-y-full group-hover:translate-y-0 hidden lg:block bg-gradient-to-t from-black/20 to-transparent z-20`}>
            <Button
              variant="ghost"
              size="sm"
              aria-label={needsSpecifications ? "Select Options" : "Add to Cart"}
              className="w-full glass-morphism border-none text-brand-navy font-black transition-all duration-300 shadow-lg"
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = '#0a2342';
                e.currentTarget.style.color = 'white';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = '#0a2342';
              }}
              onClick={handleAddToCart}
            >
              {needsSpecifications ? (
                <>
                  <Eye className="h-4 w-4 mr-2" />
                  Select Options
                </>
              ) : (
                <>
                  <ShoppingCart className="h-4 w-4 mr-2" />
                  Quick Add
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {/* Info Container */}
      <div className="p-3 sm:p-5">
        <div className="flex justify-between items-start mb-1 sm:mb-2">
          <Link to={`/product/${productId}`} className="block flex-1 mr-2">
            <h3 className="text-xs sm:text-sm font-bold text-gray-900 line-clamp-1 group-hover:text-brand-orange transition-colors duration-300 tracking-tight">
              {product.name}
            </h3>
            <p className="text-[10px] sm:text-xs text-gray-500 mt-0.5">{product.category}</p>
          </Link>
        </div>

        <div className="flex items-center justify-between mt-3 sm:mt-4">
          <div className="flex items-center gap-2">
            <p className={`text-sm sm:text-lg font-extrabold tracking-tight ${isOnSale ? 'text-red-500' : 'text-brand-navy'}`}>
              {formatPrice(effectivePrice)}
            </p>
            {isOnSale && (
              <p className="text-[10px] sm:text-xs text-gray-400 line-through">
                {formatPrice(product.price)}
              </p>
            )}
          </div>

          {/* Mobile Add to Cart (Visible on mobile, hidden on desktop hover) */}
          {!isSoldOut && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleAddToCart(e);
              }}
              className="lg:hidden p-2 rounded-lg bg-gray-100 text-brand-navy active:bg-brand-navy active:text-white transition-all duration-200"
              aria-label={needsSpecifications ? "Select Options" : "Add to Cart"}
            >
              {needsSpecifications ? (
                <Eye className="h-5 w-5" />
              ) : (
                <ShoppingCart className="h-5 w-5" />
              )}
            </button>
          )}
          {isSoldOut && (
            <span className="text-[10px] font-black uppercase tracking-widest text-red-500">
              Unavailable
            </span>
          )}
        </div>
      </div>
    </div>
  );
}