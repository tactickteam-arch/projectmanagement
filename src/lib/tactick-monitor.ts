/**
 * Tactick Monitor reporter for Next.js servers. Copy this file into the app (src/lib/ or lib/).
 *
 * Settings (server environment variables):
 *   TACTICK_MONITOR_SYSTEM   the system id in the monitor, e.g. "store-tracker"
 *   TACTICK_MONITOR_KEY      that system's key (Monitor → Setup → Show key)
 *   TACTICK_MONITOR_URL      optional, default https://tactick-monitor.vercel.app
 *
 * Without SYSTEM and KEY it does nothing, so local development and tests are unaffected. On Vercel
 * it reports from production only (not from preview deployments).
 *
 * Reporting never throws, never waits more than 3 seconds, and sends each repeated error at most
 * once every 10 seconds.
 */

import { existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import path from "node:path";

type Ev = {
  message: string;
  name?: string;
  stack?: string;
  level?: "error" | "warning";
  route?: string;
  method?: string;
  statusCode?: number;
  url?: string;
  release?: string;
  environment?: string;
  source: string;
  context?: Record<string, unknown>;
};

const recent = new Map<string, number>();
/** Error objects already reported: Next.js both logs a failed request and calls onRequestError. */
const claimed = new WeakSet<object>();
let sending = false;

function config(): { url: string; system: string; key: string } | null {
  const system = process.env.TACTICK_MONITOR_SYSTEM;
  const key = process.env.TACTICK_MONITOR_KEY;
  if (!system || !key) return null;
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return null;
  return { url: (process.env.TACTICK_MONITOR_URL ?? "https://tactick-monitor.vercel.app").replace(/\/$/, ""), system, key };
}

function toText(v: unknown): string {
  if (typeof v === "string") return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try {
    return JSON.stringify(v)?.slice(0, 500) ?? String(v);
  } catch {
    return String(v);
  }
}

const maps = new Map<string, SourceMap | null>();

function mapFor(file: string): SourceMap | null {
  if (maps.has(file)) return maps.get(file) ?? null;
  let m: SourceMap | null = null;
  try {
    if (existsSync(`${file}.map`)) m = new SourceMap(JSON.parse(readFileSync(`${file}.map`, "utf8")));
  } catch {
    m = null;
  }
  if (maps.size > 300) maps.clear();
  maps.set(file, m);
  return m;
}

/**
 * A built server stack ("at h (.next/server/chunks/ssr/x._.js:24:758)") turned back into the
 * project's files and lines ("at h (src/lib/db.ts:33:11)"), using the build's source maps.
 * Lines it cannot map stay as they are.
 */
export function mapStack(stack: string | undefined): string | undefined {
  if (!stack) return stack;
  try {
    return stack
      .split("\n")
      .map((line) =>
        line.replace(/(\(|at )((?:\/|[A-Za-z]:\\)[^()\s]+?\.js):(\d+):(\d+)(\)?)$/, (all, pre: string, file: string, l: string, c: string, post: string) => {
          const m = mapFor(file);
          if (!m) return all;
          const e = m.findEntry(Number(l) - 1, Number(c) - 1) as { originalSource?: string; originalLine?: number; originalColumn?: number };
          if (!e?.originalSource) return all;
          let src = e.originalSource.replace(/^turbopack:\/\/\/\[project\]\//, "").replace(/^webpack:\/\/[^/]*\//, "").replace(/^file:\/\//, "");
          if (src.startsWith(".")) src = path.relative(process.cwd(), path.resolve(path.dirname(file), src));
          return `${pre}${src}:${(e.originalLine ?? 0) + 1}:${(e.originalColumn ?? 0) + 1}${post}`;
        }),
      )
      .join("\n");
  } catch {
    return stack;
  }
}

/** Sends errors to the monitor. Resolves when sent (or given up); never rejects. */
export async function sendToMonitor(events: Ev[]): Promise<void> {
  const cfg = config();
  if (!cfg || sending) return;
  const now = Date.now();
  const fresh = events.filter((e) => {
    const k = `${e.message}|${e.route ?? ""}|${e.stack?.split("\n").find((l) => /^\s*at /.test(l)) ?? ""}`;
    if ((recent.get(k) ?? 0) > now - 10_000) return false;
    recent.set(k, now);
    return true;
  });
  if (recent.size > 500) for (const [k, t] of recent) if (t < now - 10_000) recent.delete(k);
  if (!fresh.length) return;
  const release = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.TACTICK_RELEASE;
  const environment = process.env.VERCEL_ENV ?? process.env.NODE_ENV;
  sending = true;
  try {
    await fetch(`${cfg.url}/api/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ system: cfg.system, key: cfg.key, runtime: "server", events: fresh.slice(0, 25).map((e) => ({ release, environment, ...e })) }),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
  } catch {
    /* the monitor being down must never affect the app */
  } finally {
    sending = false;
  }
}

/** Extra fields libraries put on errors (Prisma: code and meta; Node: errno, syscall). */
function errorFields(err: Error): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const e = err as unknown as Record<string, unknown>;
  for (const k of ["code", "meta", "errno", "syscall", "status", "statusCode", "digest", "clientVersion"]) {
    if (e[k] === undefined || e[k] === null) continue;
    try {
      out[k] = JSON.parse(JSON.stringify(e[k]).slice(0, 3000));
    } catch {
      out[k] = toText(e[k]).slice(0, 1000);
    }
  }
  if (err.cause) out.cause = err.cause instanceof Error ? `${err.cause.name}: ${err.cause.message}` : toText(err.cause);
  return out;
}

/** The reason, when the message itself is empty or ends in ":" (Prisma: "Invalid `x` invocation:"). */
function reason(err: Error, fields: Record<string, unknown>): string {
  const msg = (err.message || "").trim();
  if (msg && !/:$/.test(msg)) return msg;
  const meta = fields.meta as { driverAdapterError?: { cause?: { originalMessage?: string; kind?: string } }; message?: string; cause?: string } | undefined;
  const extra = meta?.driverAdapterError?.cause?.originalMessage ?? meta?.driverAdapterError?.cause?.kind ?? meta?.message ?? meta?.cause ?? (typeof fields.cause === "string" ? fields.cause : undefined) ?? (fields.code ? `code ${String(fields.code)}` : undefined);
  return [msg, extra].filter(Boolean).join(" ") || err.name;
}

function errorEvent(err: unknown, source: string, extra: Partial<Ev> = {}): Ev {
  if (err instanceof Error) {
    const fields = errorFields(err);
    return { message: reason(err, fields), name: err.name, stack: mapStack(err.stack), source, ...extra, context: { ...fields, ...extra.context } };
  }
  return { message: toText(err), source, ...extra };
}

/** For instrumentation.ts onRequestError. */
export async function reportRequestError(
  err: unknown,
  request: { path: string; method: string; headers: Record<string, string | string[] | undefined> },
  context: { routerKind?: string; routePath?: string; routeType?: string; renderSource?: string },
): Promise<void> {
  if (err && typeof err === "object") claimed.add(err);
  const ua = request.headers["user-agent"];
  await sendToMonitor([
    errorEvent(err, "onRequestError", {
      method: request.method,
      route: context.routePath ?? request.path,
      url: request.path,
      context: { routeType: context.routeType, renderSource: context.renderSource, router: context.routerKind, userAgent: Array.isArray(ua) ? ua[0] : ua },
    }),
  ]);
}

/** Report something by hand, e.g. in a catch block: reportProblem(err, { storeId }). */
export function reportProblem(err: unknown, context?: Record<string, unknown>, level: "error" | "warning" = "error"): void {
  void sendToMonitor([errorEvent(err, "manual", { level, context })]);
}

/**
 * Node's own runtime warnings, such as "(node:8) ExperimentalWarning: …" or
 * "(node:8) [DEP0040] DeprecationWarning: …". Node prints them with console.error, but they come from
 * Node or a library, not from a breakdown in the app, so they are not sent to the monitor.
 */
export function isRuntimeWarning(message: string): boolean {
  return /^\(node:\d+\) (?:\[[A-Z]+\d*\] )?[A-Za-z]*Warning: /.test(message);
}

/**
 * Also report what the app logs with console.error (errors it caught and logged itself, such as a
 * failed e-mail), except Node's runtime warnings. Call once, from instrumentation.ts register().
 */
export function installConsoleHook(): void {
  const g = globalThis as unknown as { __tactickConsoleHook?: boolean };
  if (g.__tactickConsoleHook || !config()) return;
  g.__tactickConsoleHook = true;
  const original = console.error;
  console.error = (...args: unknown[]) => {
    original(...args);
    try {
      const err = args.find((a) => a instanceof Error);
      const rest = args.filter((a) => a !== err).map(toText).join(" ").slice(0, 1000);
      if (!err) {
        if (typeof args[0] === "string" && isRuntimeWarning(args[0])) return;
        void sendToMonitor([{ message: args.map(toText).join(" ").slice(0, 2000), source: "console.error" }]);
        return;
      }
      // Wait a moment: if this is a failed request, onRequestError reports it with its route instead.
      setTimeout(() => {
        if (claimed.has(err)) return;
        claimed.add(err);
        void sendToMonitor([errorEvent(err, "console.error", rest ? { context: { logged: rest } } : {})]);
      }, 150);
    } catch {
      /* ignore */
    }
  };
  process.on("unhandledRejection", (reason) => void sendToMonitor([errorEvent(reason, "unhandledRejection")]));
}
