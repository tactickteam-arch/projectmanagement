// Tactick Monitor: server errors. Put this file at the app root (or src/ if the app uses src/).
// If the app already has an instrumentation.ts, add these two functions to it instead.
import type { Instrumentation } from "next";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Stack traces then name the source files (src/lib/x.ts:42), not the built bundle.
    process.setSourceMapsEnabled?.(true);
    const { installConsoleHook } = await import("./lib/tactick-monitor");
    installConsoleHook();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportRequestError } = await import("./lib/tactick-monitor");
  await reportRequestError(err, request, context);
};
