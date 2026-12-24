"use client";

import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR } from "@/lib/format";

/** One colour per stage, from the first step (slate) to the launch (green). */
const STAGE_COLOURS = ["#64748b", "#6366f1", "#8b5cf6", "#0ea5e9", "#06b6d4", "#f59e0b", "#14b8a6", "#22c55e", "#16a34a", "#f97316", "#a1a1aa"];

export function PipelineChart({ data }: { data: { label: string; count: number }[] }) {
  return (
    <div className="w-full" style={{ height: Math.max(160, data.length * 34 + 24) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 4, right: 28, top: 4, bottom: 4 }}>
          <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
          <YAxis type="category" dataKey="label" width={170} tick={{ fontSize: 12 }} stroke="var(--muted-foreground)" interval={0} />
          <Tooltip cursor={{ fill: "var(--muted)" }} formatter={(v) => [v, "Stores"]} />
          <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={18}>
            {data.map((d, i) => (
              <Cell key={d.label} fill={STAGE_COLOURS[i % STAGE_COLOURS.length]} />
            ))}
            <LabelList dataKey="count" position="right" fontSize={12} fill="var(--foreground)" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CostChart({ data }: { data: { label: string; est: number; actual: number }[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: 8, right: 8, top: 8, bottom: 4 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} stroke="var(--muted-foreground)" />
          <YAxis tickFormatter={(v: number) => formatINR(v, true)} tick={{ fontSize: 11 }} width={72} stroke="var(--muted-foreground)" />
          <Tooltip formatter={(v) => formatINR(Number(v))} cursor={{ fill: "var(--muted)" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="est" name="Estimated" fill="var(--chart-5)" radius={[3, 3, 0, 0]} />
          <Bar dataKey="actual" name="Actual" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
