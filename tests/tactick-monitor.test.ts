import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { installConsoleHook, isRuntimeWarning } from "../src/lib/tactick-monitor";

// Tactick Monitor reporter (28 Dec 2026): Node's own warnings are not app errors. The first live
// report was "(node:8) ExperimentalWarning: vm.USE_MAIN_CONTEXT_DEFAULT_LOADER …", printed by Node.

const NODE_WARNING =
  "(node:8) ExperimentalWarning: vm.USE_MAIN_CONTEXT_DEFAULT_LOADER is an experimental feature and might change at any time\n(Use `node --trace-warnings ...` to show where the warning was created)";

describe("Monitor reporter: Node warnings", () => {
  it("recognises Node's runtime warnings", () => {
    assert.equal(isRuntimeWarning(NODE_WARNING), true);
    assert.equal(isRuntimeWarning("(node:12345) [DEP0040] DeprecationWarning: The `punycode` module is deprecated."), true);
    assert.equal(isRuntimeWarning("(node:1) Warning: Closing file descriptor 5 on garbage collection"), true);
    assert.equal(isRuntimeWarning("(node:77) MaxListenersExceededWarning: Possible EventEmitter memory leak detected."), true);
  });

  it("keeps the app's own messages", () => {
    assert.equal(isRuntimeWarning("Daily alert job failed: connection refused"), false);
    assert.equal(isRuntimeWarning("E-mail not sent (node:8) Warning: in the middle"), false);
    assert.equal(isRuntimeWarning("Warning: React does not recognize the prop"), false);
  });

  describe("console.error hook", () => {
    const sent: string[] = [];
    const saved = { error: console.error, fetch: globalThis.fetch, env: { ...process.env } };
    const listeners = process.listeners("unhandledRejection");

    after(() => {
      console.error = saved.error;
      globalThis.fetch = saved.fetch;
      process.env = saved.env;
      for (const l of process.listeners("unhandledRejection")) if (!listeners.includes(l)) process.off("unhandledRejection", l);
    });

    it("sends app errors but not Node warnings", async () => {
      process.env.TACTICK_MONITOR_SYSTEM = "store-tracker";
      process.env.TACTICK_MONITOR_KEY = "test-key";
      process.env.TACTICK_MONITOR_URL = "http://monitor.invalid";
      delete process.env.VERCEL_ENV;
      globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
        sent.push(String(init?.body ?? ""));
        return new Response("{}");
      }) as typeof fetch;
      console.error = () => {};
      installConsoleHook();

      console.error(NODE_WARNING);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(sent.length, 0);

      console.error("Daily alert job failed: connection refused");
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(sent.length, 1);
      assert.match(sent[0], /Daily alert job failed/);
    });
  });
});
