/**
 * Tactick Monitor browser reporter. Sends the page's errors to the monitor.
 *
 * Catches: uncaught errors, unhandled promise rejections, console.error calls (React logs the errors
 * its error boundaries catch this way), and the site's own scripts, styles or images that fail to load.
 *
 * It never breaks the page: everything is wrapped, it sends at most 15 errors per page view, skips
 * repeats, and does nothing on localhost. No cookies, no tracking: only the error, the page address
 * and the browser.
 *
 * Built into public/tactick-errors.js by scripts/build-reporter.mjs. Next.js apps import
 * startTactickErrors() from a copy of this file (reporters/nextjs).
 */

export type TactickErrorsOptions = {
  system: string;
  endpoint: string;
  release?: string;
  /** Report on localhost too (for testing). */
  dev?: boolean;
};

type Ev = {
  message: string;
  name?: string;
  stack?: string;
  url?: string;
  release?: string;
  source: string;
  level?: "error" | "warning";
  context?: Record<string, unknown>;
};

declare global {
  interface Window {
    tactickReport?: (err: unknown, context?: Record<string, unknown>) => void;
    __tactickErrors?: boolean;
  }
}

const MAX_PER_PAGE = 15;

function text(v: unknown): string {
  if (typeof v === "string") return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try {
    return JSON.stringify(v)?.slice(0, 500) ?? String(v);
  } catch {
    return String(v);
  }
}

export function startTactickErrors(opts: TactickErrorsOptions): void {
  if (typeof window === "undefined" || window.__tactickErrors) return;
  const host = location.hostname;
  if (!opts.dev && (host === "localhost" || host === "127.0.0.1" || host === "" || host.endsWith(".local") || location.protocol === "file:")) return;
  window.__tactickErrors = true;

  let sent = 0;
  let sending = false;
  const seen = new Set<string>();
  let queue: Ev[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (!queue.length) return;
    const body = JSON.stringify({ system: opts.system, events: queue });
    queue = [];
    sending = true;
    try {
      // text/plain: a "simple" request, so no CORS pre-check; the monitor reads the JSON anyway.
      const ok = typeof navigator.sendBeacon === "function" && navigator.sendBeacon(opts.endpoint, new Blob([body], { type: "text/plain" }));
      if (!ok) void fetch(opts.endpoint, { method: "POST", body, keepalive: true, mode: "no-cors", headers: { "content-type": "text/plain" } }).catch(() => {});
    } catch {
      /* never let reporting break the page */
    } finally {
      sending = false;
    }
  }

  function push(e: Ev): void {
    try {
      if (sending || sent >= MAX_PER_PAGE) return;
      const key = `${e.message}|${(e.stack ?? "").split("\n")[1] ?? ""}`;
      if (seen.has(key)) return;
      seen.add(key);
      sent++;
      queue.push({ ...e, url: location.href, release: opts.release, message: e.message.slice(0, 4000), stack: e.stack?.slice(0, 12000) });
      if (!timer) timer = setTimeout(flush, 1500);
    } catch {
      /* ignore */
    }
  }

  function fromError(err: unknown, source: string, context?: Record<string, unknown>): Ev {
    if (err instanceof Error) return { message: err.message || err.name, name: err.name, stack: err.stack, source, context };
    if (err && typeof err === "object" && "message" in err) {
      const o = err as { message?: unknown; name?: unknown; stack?: unknown };
      return { message: String(o.message), name: typeof o.name === "string" ? o.name : undefined, stack: typeof o.stack === "string" ? o.stack : undefined, source, context };
    }
    return { message: text(err), source, context };
  }

  window.addEventListener(
    "error",
    (ev: Event) => {
      try {
        const t = ev.target as (HTMLElement & { src?: string; href?: string }) | null;
        if (t && t !== (window as unknown) && (t.tagName === "SCRIPT" || t.tagName === "LINK" || t.tagName === "IMG")) {
          // A file that failed to load. Only the site's own files: others' are not ours to fix.
          const src = t.src || t.href || "";
          if (!src || new URL(src, location.href).origin !== location.origin) return;
          push({ message: `Failed to load ${t.tagName === "LINK" ? "stylesheet" : t.tagName === "IMG" ? "image" : "script"}: ${new URL(src, location.href).pathname}`, name: "LoadError", source: "resource", level: t.tagName === "IMG" ? "warning" : "error" });
          return;
        }
        const e = ev as ErrorEvent;
        if (e.error) push(fromError(e.error, "window.onerror"));
        else push({ message: e.message || "Unknown error", source: "window.onerror", context: { file: e.filename, line: e.lineno, col: e.colno } });
      } catch {
        /* ignore */
      }
    },
    true,
  );

  window.addEventListener("unhandledrejection", (ev: PromiseRejectionEvent) => {
    try {
      const r = ev.reason;
      push(fromError(r, "unhandledrejection"));
    } catch {
      /* ignore */
    }
  });

  const original = console.error;
  console.error = function (...args: unknown[]) {
    try {
      const err = args.find((a) => a instanceof Error);
      if (err) push(fromError(err, "console.error", args.length > 1 ? { logged: args.filter((a) => a !== err).map(text).join(" ").slice(0, 1000) } : undefined));
      else if (args.length) push({ message: args.map(text).join(" ").slice(0, 2000), source: "console.error" });
    } catch {
      /* ignore */
    }
    return original.apply(this, args as []);
  };

  // Files of the site's own that failed before this reporter loaded (it loads last, with defer).
  try {
    for (const r of performance.getEntriesByType("resource") as (PerformanceResourceTiming & { responseStatus?: number })[]) {
      const status = r.responseStatus ?? 0;
      if (status < 400 || new URL(r.name).origin !== location.origin) continue;
      const kind = r.initiatorType === "img" ? "image" : r.initiatorType === "script" ? "script" : r.initiatorType === "link" || r.initiatorType === "css" ? "stylesheet" : "";
      if (kind) push({ message: `Failed to load ${kind}: ${new URL(r.name).pathname}`, name: "LoadError", source: "resource", level: kind === "image" ? "warning" : "error", context: { status } });
    }
  } catch {
    /* older browsers */
  }

  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });

  window.tactickReport = (err: unknown, context?: Record<string, unknown>) => push(fromError(err, "manual", context));
}
