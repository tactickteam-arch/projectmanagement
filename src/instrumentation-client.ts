// Tactick Monitor: browser errors. Put this file next to instrumentation.ts.
// System id in the monitor: store-tracker.
import { startTactickErrors } from "./lib/tactick-errors";

startTactickErrors({
  system: process.env.NEXT_PUBLIC_TACTICK_MONITOR_SYSTEM ?? "store-tracker",
  endpoint: `${process.env.NEXT_PUBLIC_TACTICK_MONITOR_URL ?? "https://tactick-monitor.vercel.app"}/api/ingest`,
  release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
  // Browser errors are not sent from localhost, unless this is set for a local test.
  dev: process.env.NEXT_PUBLIC_TACTICK_MONITOR_DEV === "1",
});
