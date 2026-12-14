import "server-only";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { INR_FORMAT, xlsxResponse, type SheetSpec } from "@/lib/excel";
import { formatDate } from "@/lib/format";

/**
 * PDF version of the Excel reports (asked for on 14 Dec 2026: "PDF & Excel"). Built from the same
 * SheetSpec as the Excel file, so both always carry the same columns and rows. Free, open-source
 * jsPDF + jspdf-autotable; landscape pages, sized up (A4 → A3 → A2) for the wide reports.
 */

export type ExportFormat = "xlsx" | "pdf";

export function exportFormat(v: string | null | undefined): ExportFormat | null {
  return v === "xlsx" || v === "pdf" ? v : null;
}

/** Excel or PDF download of the same sheets. `baseName` without extension. */
export async function reportResponse(format: ExportFormat, baseName: string, title: string, sheets: SheetSpec[]): Promise<Response> {
  if (format === "xlsx") return xlsxResponse(`${baseName}.xlsx`, sheets);
  const bytes = buildPdf(title, sheets);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${baseName}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

// The built-in PDF fonts cover Windows-1252 only: swap the few other characters the app uses.
const SWAPS: Record<string, string> = { "₹": "Rs ", "−": "-", "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "✓": "Yes", "✗": "No", " ": " ", " ": " ", "​": "" };
const CP1252_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

export function pdfText(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    if (SWAPS[ch] !== undefined) out += SWAPS[ch];
    else if (ch === "\n" || ch === "\t" || (ch >= " " && ch <= "~") || (ch >= " " && ch <= "ÿ") || CP1252_EXTRA.has(ch)) out += ch;
    else out += "?";
  }
  return out;
}

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cellText(v: string | number | null | undefined, numFmt?: string): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") return numFmt === INR_FORMAT ? `Rs ${inr.format(v)}` : num.format(v);
  return pdfText(DATE_RE.test(v) ? formatDate(v) : v);
}

const RAG_FILL: Record<string, [number, number, number]> = { Red: [254, 202, 202], Amber: [253, 230, 138], Green: [187, 247, 208] };

const MARGIN = 10;
// mm per Excel width unit at 8 pt (Excel widths are in characters).
const MM_PER_CHAR = 1.45;
const BASE_FONT = 8;
const MIN_FONT = 5.5;

export function buildPdf(title: string, allSheets: SheetSpec[], now = new Date()): ArrayBuffer {
  const sheets = allSheets.map((s) => ({ ...s, columns: s.columns.filter((c) => c.pdf !== false) }));
  const widest = Math.max(...sheets.map((s) => s.columns.reduce((n, c) => n + (c.width ?? 18), 0)));
  // Landscape A4, or A3 when the columns would need a font below ~7 pt on A4.
  const page = widest * MM_PER_CHAR * 0.85 <= 297 - 2 * MARGIN ? { format: "a4", width: 297 } : { format: "a3", width: 420 };
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: page.format, compress: true });
  doc.setProperties({ title: pdfText(title), creator: "Sangeetha Store Launch Tracker", author: "Sangeetha Mobiles" });
  const generated = now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const usable = page.width - 2 * MARGIN;

  sheets.forEach((s, i) => {
    if (i > 0) doc.addPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(pdfText(title), MARGIN, MARGIN + 4);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(pdfText(`${s.name !== title ? `${s.name} · ` : ""}${s.rows.length} row${s.rows.length === 1 ? "" : "s"} · generated ${generated} IST`), MARGIN, MARGIN + 10);
    doc.setTextColor(0);

    const total = s.columns.reduce((n, c) => n + (c.width ?? 18), 0);
    const scale = Math.min(1, usable / (total * MM_PER_CHAR));
    const fontSize = Math.max(MIN_FONT, Math.floor(BASE_FONT * scale * 2) / 2);
    autoTable(doc, {
      startY: MARGIN + 14,
      margin: { left: MARGIN, right: MARGIN, top: MARGIN, bottom: MARGIN + 4 },
      head: [s.columns.map((c) => pdfText(c.header))],
      body: s.rows.length ? s.rows.map((r) => s.columns.map((c) => cellText(r[c.key], c.numFmt))) : [[{ content: "Nothing to show.", colSpan: s.columns.length }]],
      theme: "grid",
      tableWidth: Math.min(usable, total * MM_PER_CHAR),
      styles: { font: "helvetica", fontSize, cellPadding: 1.2, overflow: "linebreak", valign: "top", lineColor: [210, 210, 210], lineWidth: 0.1 },
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: Object.fromEntries(
        s.columns.map((c, ci) => [ci, { cellWidth: (c.width ?? 18) * MM_PER_CHAR * scale, halign: c.numFmt || typeof s.rows[0]?.[c.key] === "number" ? "right" : "left" }]),
      ),
      didParseCell: (d) => {
        if (d.section !== "body") return;
        const fill = RAG_FILL[String(d.cell.raw)];
        if (fill) d.cell.styles.fillColor = fill;
      },
    });
  });

  // Footer on every page.
  const pages = doc.getNumberOfPages();
  const height = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(120);
    doc.text("Sangeetha Store Launch Tracker · built by tactick", MARGIN, height - 5);
    doc.text(`Page ${p} of ${pages}`, page.width - MARGIN, height - 5, { align: "right" });
  }
  return doc.output("arraybuffer");
}
