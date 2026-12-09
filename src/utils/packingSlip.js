import { escapeHtml as e } from './escapeHtml.js';
import { formatPrice } from './format.js';

const STYLES = `
  body{font-family:Arial,sans-serif;padding:40px;color:#0A192F;max-width:600px;margin:0 auto}
  h1{font-size:22px;margin-bottom:4px}
  .meta{font-size:12px;color:#888;margin-bottom:24px}
  .section{font-size:10px;font-weight:bold;text-transform:uppercase;letter-spacing:.15em;color:#aaa;margin:20px 0 8px}
  .customer{background:#f9f9f9;padding:14px 18px;border-radius:8px;font-size:13px;line-height:2}
  table{width:100%;border-collapse:collapse;margin-bottom:16px}
  th{background:#0A192F;color:#fff;padding:7px 10px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.1em}
  td{padding:8px 10px;border-bottom:1px solid #eee;font-size:13px}
  .totals td{padding:6px 10px}
  .grand td{font-size:15px;font-weight:900;border-top:2px solid #0A192F;padding-top:10px}
  .footer{margin-top:40px;text-align:center;font-size:10px;color:#ccc}
  .status{display:inline-block;padding:3px 10px;border-radius:20px;font-size:10px;font-weight:bold;background:#f3f4f6}
`;

const row = (label, amount, style = '') =>
  `<tr${style}><td>${e(label)}</td><td style="text-align:right">${e(amount)}</td></tr>`;

/** Builds the printable packing-slip HTML document. Every interpolated value is escaped. */
export function buildPackingSlipHtml(order, invoiceNumber) {
  const items = (order.items || []).map((item) => {
    const details = [
      item.size ? `Size: ${e(item.size)}` : '',
      item.color ? `Color: ${e(item.color)}` : '',
      item.hoodieType ? `Type: ${e(item.hoodieType)}` : '',
      item.isCropTop ? 'Crop Top' : '',
      item.frontLogo ? `Front: ${e(item.frontLogo)}` : '',
    ].filter(Boolean).join(' · ') || '—';
    const setLines = item.isProductSet && item.setProducts?.length
      ? '<br>' + item.setProducts.map((sp) =>
        `<span style="color:#666;font-size:10px">&nbsp;&nbsp;${e(sp.quantity)}x ${e(sp.productName)}${sp.color ? ' · ' + e(sp.color) : ''}${sp.size ? ' · ' + e(sp.size) : ''}</span>`).join('<br>')
      : '';
    return `<tr>
  <td>${item.isProductSet ? "<strong style='color:#FF6B00'>[Bundle]</strong> " : ''}${e(item.name)}</td>
  <td style="color:#999;font-size:11px">${details}${setLines}</td>
  <td>${e(item.qty)}</td>
  <td>${e(formatPrice((item.price || 0) * (item.qty || 1)))}</td>
</tr>`;
  }).join('');

  const totals = [
    row('Subtotal', formatPrice(order.subtotal || 0)),
    order.logoFees > 0 ? row('Additional logo fees', formatPrice(order.logoFees)) : '',
    order.referralDiscount > 0 ? row('Referral discount', '-' + formatPrice(order.referralDiscount), ' style="color:green"') : '',
    order.couponDiscount > 0 ? row('Coupon discount', '-' + formatPrice(order.couponDiscount), ' style="color:green"') : '',
    order.discount > 0 ? row('Discount', '-' + formatPrice(order.discount), ' style="color:green"') : '',
    order.deliveryFee > 0 ? row('Delivery', formatPrice(order.deliveryFee)) : '',
  ].filter(Boolean).join('\n  ');

  const customer = order.customer || {};
  return `<!DOCTYPE html><html><head><title>Packing Slip - ${e(order.orderId)}</title>
<style>${STYLES}</style></head><body>
<h1>Life at DAUST &mdash; Packing Slip</h1>
<div class="meta">Order <strong>${e(order.orderId)}</strong> &nbsp;·&nbsp; ${e(new Date(order.createdAt).toLocaleString())} &nbsp;·&nbsp; <span class="status">${e(order.status)}</span>${invoiceNumber ? ` &nbsp;·&nbsp; Invoice: ${e(invoiceNumber)}` : ''}</div>
<div class="section">Customer</div>
<div class="customer"><strong>${e(customer.name)}</strong><br>📞 ${e(customer.phone)}<br>📍 ${e(customer.location)}</div>
<div class="section">Items</div>
<table><thead><tr><th>Item</th><th>Details</th><th>Qty</th><th>Price</th></tr></thead><tbody>
${items}
</tbody></table>
<table class="totals"><tbody>
  ${totals}
  <tr class="grand"><td><strong>Total</strong></td><td style="text-align:right"><strong>${e(formatPrice(order.total || 0))}</strong></td></tr>
</tbody></table>
<div class="footer">Life at DAUST Store &nbsp;·&nbsp; DAUST Campus &nbsp;·&nbsp; Printed ${e(new Date().toLocaleString())}</div>
</body></html>`;
}
