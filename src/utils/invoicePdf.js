// Invoice PDF: a pure model builder (unit-tested) and a lazy-loaded jsPDF renderer.
// jsPDF is only ever loaded through import() so it stays out of the storefront bundle.

// ASCII-only amounts: jsPDF's standard fonts cannot render U+2212 or U+202F.
export function formatPdfAmount(n) {
    const abs = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return `${n < 0 ? "-" : ""}${abs} CFA`;
}

const formatDate = (ts) =>
    ts == null
        ? null
        : new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const WATERMARKS = { open: "DRAFT", paid: "PAID", cancelled: "CANCELLED" };

export function buildInvoicePdfModel({ invoice, summary, paymentInfo, deliveryLocation }) {
    const money = (n) => ["", "", formatPdfAmount(n)];
    const rows = summary.lines.map((l) => [l.name, String(l.qty), formatPdfAmount(l.unitPrice), formatPdfAmount(l.amount)]);
    rows.push(["Additional logo fees", ...money(summary.logoFees)]);
    if (summary.memberDiscounts > 0) rows.push(["Member discounts", ...money(-summary.memberDiscounts)]);
    if (summary.reconciliation !== 0) rows.push(["Other order adjustments", ...money(summary.reconciliation)]);
    for (const line of summary.adjustmentLines) {
        const adj = invoice.adjustments.find((a) => a.id === line.id);
        const label = adj?.mode === "percent" ? `${line.label} (${adj.value}%)` : line.label;
        rows.push([label, ...money(line.amount)]);
    }
    if (summary.deliveryFees > 0) {
        rows.push([deliveryLocation ? `Delivery to ${deliveryLocation}` : "Delivery", ...money(summary.deliveryFees)]);
    }

    const e = invoice.entity;
    return {
        fileName: `${invoice.number}_${slug(e.name)}.pdf`,
        watermark: WATERMARKS[invoice.status] ?? null,
        header: { number: invoice.number, issued: formatDate(invoice.issuedAt), due: formatDate(invoice.dueDate) },
        billedTo: [e.name, e.contactName, e.phone, e.email].filter(Boolean),
        rows,
        total: formatPdfAmount(summary.total),
        paymentInfo: paymentInfo ?? "",
        notes: invoice.notes ?? "",
    };
}

export async function downloadInvoicePdf(input) {
    const { jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const model = buildInvoicePdfModel(input);
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const M = 16;
    const navy = [10, 25, 47];

    if (model.watermark) {
        doc.saveGraphicsState();
        doc.setGState(new doc.GState({ opacity: 0.12 }));
        doc.setTextColor(120, 120, 120);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(model.watermark.length > 5 ? 70 : 110);
        doc.text(model.watermark, W / 2, H / 2, { align: "center", angle: 45 });
        doc.restoreGraphicsState();
    }

    doc.setTextColor(...navy);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text("LIFE AT DAUST", M, 22);
    doc.setFontSize(16);
    doc.text(`INVOICE ${model.header.number}`, W - M, 22, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    const dates = [model.header.issued && `Issued ${model.header.issued}`, model.header.due && `Due ${model.header.due}`]
        .filter(Boolean)
        .join(" · ");
    if (dates) doc.text(dates, W - M, 29, { align: "right" });

    doc.setFont("helvetica", "bold");
    doc.text("Billed to:", M, 42);
    doc.setFont("helvetica", "normal");
    const [name, ...rest] = model.billedTo;
    doc.text(name, M + 22, 42);
    if (rest.length) doc.text(rest.join(" · "), M + 22, 48);

    autoTable(doc, {
        startY: 58,
        head: [["Item", "Qty", "Unit price", "Amount"]],
        body: model.rows,
        theme: "plain",
        headStyles: { fillColor: navy, textColor: 255, fontStyle: "bold" },
        styles: { fontSize: 10, cellPadding: 2.5 },
        columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } },
        margin: { left: M, right: M },
    });

    let y = doc.lastAutoTable.finalY + 10;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("TOTAL", W - M - 50, y, { align: "right" });
    doc.text(model.total, W - M, y, { align: "right" });

    doc.setFontSize(10);
    y += 14;
    const block = (label, text) => {
        if (!text) return;
        doc.setFont("helvetica", "bold");
        doc.text(`${label}:`, M, y);
        doc.setFont("helvetica", "normal");
        const lines = doc.splitTextToSize(text, W - 2 * M - 20);
        doc.text(lines, M + 20, y);
        y += lines.length * 5 + 4;
    };
    block("Payment", model.paymentInfo);
    block("Notes", model.notes);

    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    doc.text("Life at DAUST Store · shop.daustgov.com", W / 2, H - 10, { align: "center" });

    doc.save(model.fileName);
}
