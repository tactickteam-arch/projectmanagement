import "server-only";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import type { CompletionData, CompletionStepInput } from "@/lib/completion";
import { ownDelay } from "@/lib/completion";
import { addDays, daysBetween, formatDateOnly, parseDateOnly } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { pdfText } from "@/lib/pdf";

/**
 * Store completion report (23 Dec 2026): one A4 PDF per store, built with jsPDF only (free, no
 * browser). Page 1: the headline numbers, the stages against the plan, on time against late, and the
 * departments that added the delays. Page 2 on: every step with its TAT.
 */

type RGB = [number, number, number];
const C = {
  ink: [15, 23, 42] as RGB,
  text: [30, 41, 59] as RGB,
  muted: [100, 116, 139] as RGB,
  line: [226, 232, 240] as RGB,
  soft: [248, 250, 252] as RGB,
  brand: [200, 30, 40] as RGB,
  green: [22, 163, 74] as RGB,
  red: [220, 38, 38] as RGB,
  amber: [245, 158, 11] as RGB,
  sky: [2, 132, 199] as RGB,
  violet: [124, 58, 237] as RGB,
  plan: [203, 213, 225] as RGB,
  slate: [148, 163, 184] as RGB,
};

export interface CompletionReportInput {
  store: { name: string; storeCode: string; city: string; stateName: string; ownerName: string; keyHandoverDate: string | null; targetLaunchDate: string | null; actualLaunchDate: string | null };
  steps: CompletionStepInput[];
  data: CompletionData;
  today: string;
  generatedAt: Date;
}

const W = 210;
const M = 14;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function buildCompletionPdf(input: CompletionReportInput): ArrayBuffer {
  const { store, data, today } = input;
  const launched = !!store.actualLaunchDate;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  const title = launched ? "Store completion report" : "Store progress report";
  doc.setProperties({ title: pdfText(`${title} — ${store.storeCode} ${store.name}`), creator: "Sangeetha Store Launch Tracker", author: "Sangeetha Mobiles" });
  const fill = (c: RGB) => doc.setFillColor(c[0], c[1], c[2]);
  const draw = (c: RGB) => doc.setDrawColor(c[0], c[1], c[2]);
  const ink = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  const font = (size: number, style: "normal" | "bold" = "normal") => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
  };
  const t = (s: string, x: number, y: number, opts?: Parameters<typeof doc.text>[3]) => doc.text(pdfText(s), x, y, opts);

  // Header band
  fill(C.ink);
  doc.rect(0, 0, W, 38, "F");
  fill(C.brand);
  doc.roundedRect(M, 9, 7, 7, 1.2, 1.2, "F");
  ink([255, 255, 255]);
  font(9, "bold");
  t("S", M + 3.5, 13.9, { align: "center" });
  font(8.5);
  ink([203, 213, 225]);
  t("Sangeetha Mobiles · Store Launch Tracker", M + 10, 13.8);
  ink([255, 255, 255]);
  font(17, "bold");
  t(title, M, 25);
  font(10.5);
  ink([226, 232, 240]);
  t(`${store.name}  ·  ${store.storeCode}  ·  ${store.city}, ${store.stateName}`, M, 32);
  // Status chip on the right
  const chip = launched ? `LAUNCHED ${formatDate(store.actualLaunchDate)}` : `IN PROGRESS · AS OF ${formatDate(today)}`;
  font(8, "bold");
  const cw = doc.getTextWidth(pdfText(chip)) + 8;
  fill(launched ? C.green : C.amber);
  doc.roundedRect(W - M - cw, 10, cw, 7, 3.5, 3.5, "F");
  ink(launched ? [255, 255, 255] : C.ink);
  t(chip, W - M - cw / 2, 14.7, { align: "center" });
  font(8);
  ink([148, 163, 184]);
  t(`Store owner: ${store.ownerName}`, W - M, 25, { align: "right" });
  t(`Keys (Day 0): ${store.keyHandoverDate ? formatDate(store.keyHandoverDate) : "not yet"}`, W - M, 30, { align: "right" });

  // Headline numbers
  let y = 46;
  const inTracker = data.onTime + data.late;
  const kpis: { label: string; value: string; sub: string; color: RGB }[] = [
    { label: "Steps done", value: `${data.done} of ${data.total}`, sub: data.beforeTracker ? `${data.beforeTracker} done before the tracker` : data.open ? `${data.open} still open` : "All steps done", color: C.sky },
    {
      label: "On time",
      value: inTracker ? `${Math.round((data.onTime / inTracker) * 100)}%` : "—",
      sub: inTracker ? `${data.onTime} on time · ${data.late} late` : "No step completed yet",
      color: !inTracker ? C.slate : data.late ? C.amber : C.green,
    },
    {
      label: launched ? "Day 0 to launch" : "Days since Day 0",
      value: data.keysToLaunch !== null ? plural(data.keysToLaunch, "day") : "—",
      sub: store.keyHandoverDate ? (launched ? "Keys to soft launch" : "Setup clock so far") : "Keys not received yet",
      color: C.violet,
    },
    {
      label: "Launch against target",
      value: !store.targetLaunchDate ? "—" : launched ? (data.launchSlip && data.launchSlip > 0 ? `${plural(data.launchSlip, "day")} late` : "On time") : data.launchSlip !== null && data.launchSlip > 0 ? `${plural(data.launchSlip, "day")} past` : `in ${plural(-(data.launchSlip ?? 0), "day")}`,
      sub: store.targetLaunchDate ? `Target ${formatDate(store.targetLaunchDate)}` : "No target yet",
      color: launched && data.launchSlip !== null && data.launchSlip > 0 ? C.red : C.green,
    },
  ];
  const kw = (W - 2 * M - 3 * 4) / 4;
  kpis.forEach((k, i) => {
    const x = M + i * (kw + 4);
    fill(C.soft);
    draw(C.line);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, kw, 23, 2, 2, "FD");
    fill(k.color);
    doc.rect(x + 0.2, y + 21.2, kw - 0.4, 1.6, "F");
    font(7.5);
    ink(C.muted);
    t(k.label.toUpperCase(), x + 4, y + 6);
    font(15, "bold");
    ink(C.ink);
    t(k.value, x + 4, y + 14);
    font(7.5);
    ink(C.muted);
    t(k.sub, x + 4, y + 19, { maxWidth: kw - 6 });
  });

  // Stages: plan against actual (a simple timeline)
  y = 78;
  sectionTitle(doc, "Stages: plan and actual", y, "Grey = planned · green = done on time · red = finished after the plan · amber = still open");
  y += 9;
  const stages = data.stages;
  const dates = stages.flatMap((s) => [s.planned?.start, s.planned?.end, s.actual?.start, s.actual?.end ?? (s.actual ? today : null)]).filter((d): d is string => !!d);
  if (store.targetLaunchDate) dates.push(store.targetLaunchDate);
  if (!launched) dates.push(today);
  const labelW = 40;
  const x0 = M + labelW;
  const x1 = W - M - 18;
  if (dates.length) {
    const lo = addDays(parseDateOnly(dates.sort()[0]), -2);
    const hi = addDays(parseDateOnly(dates.sort().at(-1) as string), 2);
    const span = Math.max(1, daysBetween(lo, hi));
    const X = (d: string) => x0 + (daysBetween(lo, parseDateOnly(d)) / span) * (x1 - x0);
    const rowH = 7.2;
    const top = y;
    const bottom = y + stages.length * rowH;
    // Grid and date ticks
    doc.setLineWidth(0.15);
    draw(C.line);
    const ticks = 6;
    font(6.5);
    ink(C.muted);
    for (let i = 0; i <= ticks; i++) {
      const d = formatDateOnly(addDays(lo, Math.round((span * i) / ticks)));
      const x = X(d);
      doc.line(x, top - 1, x, bottom);
      t(shortDate(d), x, bottom + 3.5, { align: "center" });
    }
    const markers: { d: string; color: RGB; label: string }[] = [];
    const marker = (d: string | null, color: RGB, label: string) => {
      if (d) markers.push({ d, color, label });
    };
    const drawMarkers = () => {
      // Same day: one line, one label ("Target · Launch"). Close together: the next label goes a line up.
      const byDay = new Map<string, { color: RGB; labels: string[] }>();
      for (const m of markers) {
        const e = byDay.get(m.d);
        if (e) e.labels.push(m.label);
        else byDay.set(m.d, { color: m.color, labels: [m.label] });
      }
      let lastX = -99;
      let lift = 0;
      for (const [d, m] of [...byDay].sort((a, b) => a[0].localeCompare(b[0]))) {
        const x = X(d);
        const label = m.labels.join(" · ");
        font(6.5, "bold");
        const w = doc.getTextWidth(pdfText(label));
        lift = x - lastX < w / 2 + 7 ? (lift ? 0 : 3) : 0;
        lastX = x;
        draw(m.color);
        doc.setLineWidth(0.35);
        doc.setLineDashPattern([1, 0.8], 0);
        doc.line(x, top - 2 - lift, x, bottom);
        doc.setLineDashPattern([], 0);
        ink(m.color);
        t(label, x, top - 2.8 - lift, { align: "center" });
      }
    };
    stages.forEach((s, i) => {
      const ry = top + i * rowH;
      if (i % 2 === 0) {
        fill(C.soft);
        doc.rect(M, ry, W - 2 * M, rowH, "F");
      }
      font(7.5, "bold");
      ink(C.text);
      t(s.label, M + 1.5, ry + 3.4);
      font(6.3);
      ink(C.muted);
      t(oneLine(doc, s.title.replace(/^[^·]*·\s*/, ""), labelW - 3), M + 1.5, ry + 6.2);
      if (s.planned) {
        fill(C.plan);
        doc.roundedRect(X(s.planned.start), ry + 1.4, Math.max(0.8, X(s.planned.end) - X(s.planned.start)), 2.2, 0.8, 0.8, "F");
      }
      if (s.actual) {
        const end = s.actual.end ?? today;
        const color = s.beforeTracker ? C.slate : !s.actual.end ? C.amber : s.planned && s.actual.end > s.planned.end ? C.red : C.green;
        fill(color);
        doc.roundedRect(X(s.actual.start), ry + 4.1, Math.max(0.8, X(end) - X(s.actual.start)), 2.2, 0.8, 0.8, "F");
      }
      if (s.beforeTracker) {
        font(6.3);
        ink(C.slate);
        t("done before the tracker", s.actual ? Math.min(X(s.actual.end ?? s.actual.start) + 2, x1 - 26) : x0 + 1, ry + 4.6);
      }
      font(6.8, "bold");
      ink(s.late ? C.red : C.muted);
      t(`${s.done}/${s.total}${s.late ? ` · ${s.late} late` : ""}`, W - M - 1, ry + 4.6, { align: "right" });
    });
    marker(store.keyHandoverDate, C.violet, "Day 0");
    marker(store.targetLaunchDate, C.red, "Target");
    if (store.actualLaunchDate) marker(store.actualLaunchDate, C.green, "Launch");
    else marker(today, C.sky, "Today");
    drawMarkers();
    y = bottom + 9;
  } else {
    font(9);
    ink(C.muted);
    t("No dates yet.", M, y + 4);
    y += 12;
  }

  // On time against late (donut) | departments that added the delays (bars)
  const half = (W - 2 * M - 8) / 2;
  sectionTitle(doc, "On time against late", y, "Steps completed in the tracker", half);
  sectionTitle(doc, "Which department added the delay", y, "Days each department's own late steps added", half, M + half + 8);
  const cy = y + 32;
  const cx = M + 24;
  const parts: { n: number; color: RGB; label: string }[] = [
    { n: data.onTime, color: C.green, label: "On time" },
    { n: data.late, color: C.red, label: "Late" },
    { n: data.open, color: C.plan, label: "Still open" },
    { n: data.beforeTracker, color: C.slate, label: "Done before the tracker" },
  ];
  donut(doc, cx, cy, 19, 11.5, parts);
  font(15, "bold");
  ink(C.ink);
  t(inTracker ? `${Math.round((data.onTime / inTracker) * 100)}%` : "—", cx, cy + 1, { align: "center" });
  font(6.5);
  ink(C.muted);
  t("on time", cx, cy + 5, { align: "center" });
  parts.filter((p, i) => i < 2 || p.n > 0).forEach((p, i) => {
    const ly = y + 18 + i * 7.5;
    fill(p.color);
    doc.roundedRect(M + 50, ly - 2.6, 3.2, 3.2, 0.7, 0.7, "F");
    font(8.5, "bold");
    ink(C.text);
    t(String(p.n), M + 55.5, ly);
    font(8);
    ink(C.muted);
    t(p.label, M + 62, ly);
  });

  const bx = M + half + 8;
  const bars = data.deptDelays.slice(0, 7);
  if (bars.length) {
    const maxDays = Math.max(...bars.map((b) => b.days));
    const barLeft = bx + 42;
    const barW = half - 42 - 16;
    bars.forEach((b, i) => {
      const by = y + 13 + i * 7.3;
      font(7.5);
      ink(C.text);
      t(b.label, bx, by + 2.4, { maxWidth: 40 });
      fill(C.line);
      doc.roundedRect(barLeft, by, barW, 3.4, 1.2, 1.2, "F");
      fill(i === 0 ? C.red : [239, 68, 68]);
      doc.roundedRect(barLeft, by, Math.max(1.2, (b.days / maxDays) * barW), 3.4, 1.2, 1.2, "F");
      font(7.2, "bold");
      ink(C.red);
      t(`${b.days}d`, barLeft + barW + 2, by + 2.6);
      font(6.2);
      ink(C.muted);
      t(plural(b.steps, "step"), barLeft + barW + 8, by + 2.6);
    });
  } else {
    font(9);
    ink(C.green);
    t(data.late || data.openLate ? "Every late step was held up by an earlier one." : "No delays. Every step finished on time.", bx, y + 20, { maxWidth: half });
  }
  y = cy + 26;

  // Biggest delays
  if (data.worst.length) {
    sectionTitle(doc, "Biggest delays", y, "Days late, and the days the step added itself (the rest came from an earlier step)");
    autoTable(doc, {
      startY: y + 6,
      margin: { left: M, right: M, bottom: 16 },
      head: [["Step", "Filled in by", "Days late", "Added itself"]],
      body: data.worst.slice(0, 6).map((w) => [pdfText(`${w.code} ${w.name}`), pdfText(w.teams || "—"), String(w.daysLate), String(w.ownDays)]),
      theme: "plain",
      styles: { font: "helvetica", fontSize: 7.8, cellPadding: 1.4, textColor: C.text, lineColor: C.line, lineWidth: { bottom: 0.15 } },
      headStyles: { fontStyle: "bold", textColor: C.muted, fontSize: 7 },
      columnStyles: { 0: { cellWidth: 70 }, 2: { halign: "right", cellWidth: 20, textColor: C.red, fontStyle: "bold" }, 3: { halign: "right", cellWidth: 22 } },
    });
  }

  // Page 2: every step
  doc.addPage();
  fill(C.ink);
  doc.rect(0, 0, W, 20, "F");
  font(11, "bold");
  ink([255, 255, 255]);
  t(`Every step · ${store.storeCode} ${store.name}`, M, 9.5);
  font(7.5);
  ink([203, 213, 225]);
  // A store added part-way counts TAT from the day it joined the tracker (decided 24 Dec 2026).
  const partWay = input.steps.some((s) => s.tat.kind === "before_tracker");
  const joinedOn = input.steps.find((s) => s.tatFromJoin && s.tatStart)?.tatStart ?? null;
  t(
    partWay
      ? `TAT = completion date − start date. Added part-way: TAT counts from the day it joined the tracker${joinedOn ? ` (${formatDate(joinedOn)})` : ""}.`
      : "TAT = completion date − start date. Steps after the token advance count from the token payment.",
    M,
    15,
  );
  autoTable(doc, {
    startY: 26,
    margin: { left: M, right: M, top: 14, bottom: 16 },
    head: [["Step", "Responsible", "Start", "Due", "Completed", "TAT", "Plan", "Late", "Result"]],
    body: input.steps.map((s) => {
      const result = s.tat.kind === "before_tracker" ? "Before tracker" : s.done ? ((s.daysLate ?? 0) > 0 ? "Late" : "On time") : s.overdue ? "Open · late" : "Open";
      return [
        pdfText(`${s.code} ${s.displayName}`),
        pdfText(s.responsible?.name ?? "—"),
        s.actualStart ? formatDate(s.actualStart) : "—",
        s.plannedEnd ? formatDate(s.plannedEnd) : "—",
        s.completedOn ? formatDate(s.completedOn) : "—",
        s.tatDays !== null ? `${s.tatDays}d` : "—",
        s.plannedDays !== null ? `${s.plannedDays}d` : "—",
        (s.daysLate ?? 0) > 0 ? `${s.daysLate}d` : "—",
        result,
      ];
    }),
    theme: "grid",
    styles: { font: "helvetica", fontSize: 7.4, cellPadding: 1.5, textColor: C.text, lineColor: C.line, lineWidth: 0.15, valign: "middle" },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: C.soft },
    columnStyles: { 0: { cellWidth: 52 }, 1: { cellWidth: 30 }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" }, 8: { cellWidth: 21, fontStyle: "bold" } },
    didParseCell: (d) => {
      if (d.section !== "body" || d.column.index !== 8) return;
      const v = String(d.cell.raw);
      d.cell.styles.textColor = v === "On time" ? C.green : v.includes("late") || v === "Late" ? C.red : C.muted;
    },
  });
  const own = input.steps.filter((s) => (s.daysLate ?? 0) > 0).map((s) => ({ s, own: ownDelay(s, input.steps, today) }));
  if (own.length) {
    const fy = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;
    font(7.2);
    ink(C.muted);
    t("How the department chart is counted: a late step counts against the departments that fill it in, only for the days it added itself. Days it could not start because an earlier step finished late stay with that earlier step.", M, fy + 6, { maxWidth: W - 2 * M });
  }

  // Footer
  const pages = doc.getNumberOfPages();
  const generated = input.generatedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    draw(C.line);
    doc.setLineWidth(0.2);
    doc.line(M, 287, W - M, 287);
    font(7);
    ink(C.muted);
    t(`Sangeetha Store Launch Tracker · generated ${generated} IST · built by tactick`, M, 291.5);
    t(`Page ${p} of ${pages}`, W - M, 291.5, { align: "right" });
  }
  return doc.output("arraybuffer");
}

function sectionTitle(doc: jsPDF, title: string, y: number, sub: string, width = W - 2 * M, x = M) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(C.ink[0], C.ink[1], C.ink[2]);
  doc.text(pdfText(title), x, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(C.muted[0], C.muted[1], C.muted[2]);
  doc.text(pdfText(sub), x, y + 4, { maxWidth: width });
}

/** The text cut to one line of the given width, with "…" when cut. */
function oneLine(doc: jsPDF, text: string, width: number): string {
  if (doc.getTextWidth(pdfText(text)) <= width) return text;
  let s = text;
  while (s.length > 1 && doc.getTextWidth(pdfText(`${s}…`)) > width) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

function shortDate(d: string): string {
  const s = formatDate(d);
  return s.slice(0, s.lastIndexOf(" "));
}

/** A ring chart drawn as filled polygons (jsPDF has no arc fill). */
function donut(doc: jsPDF, cx: number, cy: number, r: number, inner: number, parts: { n: number; color: RGB }[]) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  if (!total) {
    doc.setFillColor(C.line[0], C.line[1], C.line[2]);
    doc.circle(cx, cy, r, "F");
  } else {
    let a0 = -Math.PI / 2;
    for (const p of parts) {
      if (!p.n) continue;
      const a1 = a0 + (p.n / total) * Math.PI * 2;
      const steps = Math.max(2, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 90));
      const pts: [number, number][] = [[cx, cy]];
      for (let i = 0; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      const rel = pts.slice(1).map((pt, i) => [pt[0] - pts[i][0], pt[1] - pts[i][1]] as [number, number]);
      doc.setFillColor(p.color[0], p.color[1], p.color[2]);
      doc.lines(rel, cx, cy, [1, 1], "F", true);
      a0 = a1;
    }
  }
  doc.setFillColor(255, 255, 255);
  doc.circle(cx, cy, inner, "F");
}
