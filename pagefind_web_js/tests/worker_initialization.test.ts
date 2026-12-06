// CUSTOM CHANGES START: exercise worker initialization and fallback with a controlled clock.
import test from "ava";

type Message = { id: string; instanceId: string; method: string; args: any[] };

async function withWorkerTest(t: any, scenario: (context: any) => Promise<void>) {
  const globals = globalThis as any;
  const original = {
    window: globals.window,
    document: globals.document,
    Worker: globals.Worker,
    pagefind_version: globals.pagefind_version,
    wasm_bindgen: globals.wasm_bindgen,
    setTimeout: globals.setTimeout,
    clearTimeout: globals.clearTimeout,
    warn: console.warn,
  };
  const timers = new Map<number, { at: number; callback: () => void }>();
  let now = 0;
  let nextTimer = 1;
  const warnings: any[][] = [];
  let worker: MockWorker;

  class MockWorker {
    listeners: Record<string, (event: any) => void> = {};
    messages: Message[] = [];
    terminated = false;

    constructor(_url: string) {
      worker = this;
    }

    addEventListener(type: string, listener: (event: any) => void) {
      this.listeners[type] = listener;
    }

    postMessage(message: Message) {
      this.messages.push(message);
      if (message.method === "destroy" || message.method === "options") {
        queueMicrotask(() => this.respond(message));
      }
    }

    respond(message: Message, error?: string) {
      this.listeners.message({ data: { id: message.id, result: true, error } });
    }

    terminate() {
      this.terminated = true;
    }
  }

  globals.window = { location: { origin: "https://example.com" } };
  globals.document = {};
  globals.Worker = MockWorker;
  globals.pagefind_version = "0.0.0";
  globals.wasm_bindgen = {};
  globals.setTimeout = (callback: () => void, delay: number, ...args: any[]) => {
    if (delay !== 5000) return original.setTimeout(callback, delay, ...args);
    const id = nextTimer++;
    timers.set(id, { at: now + delay, callback: () => callback(...args) });
    return id;
  };
  globals.clearTimeout = (id: any) => {
    if (typeof id === "number") timers.delete(id);
    else original.clearTimeout(id);
  };
  console.warn = (...args: any[]) => warnings.push(args);

  let restoreInit = () => {};
  let anchor: { waitForInit(): Promise<void>; destroy(): Promise<void> } | undefined;
  let subject: { waitForInit(): Promise<void>; destroy(): Promise<void> } | undefined;

  try {
    const { Pagefind } = await import("../lib/coupled_search.js");
    const { PagefindWrapper } = await import("../lib/search_wrapper.js");
    const originalInit = Pagefind.prototype.init;
    restoreInit = () => { Pagefind.prototype.init = originalInit; };
    Pagefind.prototype.init = async () => {};

    // Keep the shared worker alive while a failed instance falls back.
    anchor = new PagefindWrapper();
    worker!.respond(worker!.messages[0]);
    await anchor.waitForInit();
    t.is(timers.size, 0);

    subject = new PagefindWrapper();
    const init = worker!.messages[worker!.messages.length - 1];
    const advance = (milliseconds: number) => {
      now += milliseconds;
      for (const [id, timer] of timers) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.callback();
        }
      }
    };
    await scenario({ subject, worker: worker!, init, timers, warnings, advance });
  } finally {
    if (subject) await subject.destroy();
    if (anchor) await anchor.destroy();
    restoreInit();
    globals.window = original.window;
    globals.document = original.document;
    globals.Worker = original.Worker;
    globals.pagefind_version = original.pagefind_version;
    globals.wasm_bindgen = original.wasm_bindgen;
    globals.setTimeout = original.setTimeout;
    globals.clearTimeout = original.clearTimeout;
    console.warn = original.warn;
  }
}

test.serial("successful worker initialization cancels its timeout", async t => {
  await withWorkerTest(t, async ({ subject, worker, init, timers, warnings, advance }) => {
    t.is(timers.size, 1);
    worker.respond(init);
    await subject.waitForInit();
    t.is(timers.size, 0);
    advance(5001);
    t.is(warnings.length, 0);
    await subject.options({ baseUrl: "/worker/" });
    t.true(worker.messages.some((message: Message) => message.method === "options" && message.instanceId === init.instanceId));
  });
});

test.serial("worker initialization times out and falls back", async t => {
  await withWorkerTest(t, async ({ subject, worker, init, timers, warnings, advance }) => {
    advance(4999);
    t.is(timers.size, 1);
    t.is(warnings.length, 0);
    advance(1);
    await subject.waitForInit();
    t.is(timers.size, 0);
    t.is(warnings.length, 1);
    t.is(warnings[0][1].message, "Worker initialization timeout");
    t.true(worker.messages.some((message: Message) => message.method === "destroy" && message.instanceId === init.instanceId));
    await subject.options({ baseUrl: "/fallback/" });
    t.is(subject.fallback.primary.baseUrl, "/fallback/");
    worker.respond(init); // A late reply must not undo the fallback.
    await subject.options({ baseUrl: "/still-fallback/" });
    t.is(subject.fallback.primary.baseUrl, "/still-fallback/");
  });
});

test.serial("worker initialization failure cancels its timeout and falls back", async t => {
  await withWorkerTest(t, async ({ subject, worker, init, timers, warnings, advance }) => {
    worker.respond(init, "initialization failed");
    await subject.waitForInit();
    t.is(timers.size, 0);
    t.is(warnings.length, 1);
    t.is(warnings[0][1].message, "initialization failed");
    t.true(worker.messages.some((message: Message) => message.method === "destroy" && message.instanceId === init.instanceId));
    advance(5001);
    t.is(warnings.length, 1);
    await subject.options({ baseUrl: "/fallback/" });
    t.is(subject.fallback.primary.baseUrl, "/fallback/");
  });
});
// CUSTOM CHANGES END
