import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { useRewind } from "../src/controls/rewind/useRewind.js";

function fakeCore() {
  const emitter = new EventEmitter();
  const calls = [];
  return {
    emitter: { emitter },
    calls,
    addEventListener: (event, listener) => emitter.on(event, listener),
    removeEventListener: (event, listener) => emitter.off(event, listener),
    getDuration: () => Infinity,
    getPosition: () => 0,
    getState: () => "Playing",
    isPaused: () => false,
    isSeeking: () => false,
    load: (source) => calls.push(["load", source]),
    play: () => {},
    seekTo: (seconds) => calls.push(["seek", seconds]),
    setPlaybackRate: () => {},
  };
}

async function mountRewind(t, { core = fakeCore(), livestreamId = 42 } = {}) {
  const dom = new JSDOM("<div id='root'></div>", {
    url: "https://player.kick.com/lonerbox",
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map();
  for (const [name, value] of Object.entries(globals)) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }

  const root = createRoot(document.getElementById("root"));
  let mounted = true;
  const unmount = async () => {
    if (!mounted) return;
    await act(async () => root.unmount());
    mounted = false;
  };
  t.after(async () => {
    await unmount();
    dom.window.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  let rewind;
  function RewindProbe({ livestreamId }) {
    rewind = useRewind(core, livestreamId);
    return null;
  }
  const render = (id) =>
    act(async () =>
      root.render(React.createElement(RewindProbe, { livestreamId: id })),
    );
  await render(livestreamId);
  return { core, rewind: () => rewind, render, unmount };
}

const recording = (id, start_time = "2026-12-01 17:00:00") => ({
  id,
  is_live: true,
  source: `${id}.m3u8`,
  start_time,
});

test("recording discovery backs off when no recording appears, up to 15 minutes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://kick.com/api/v2/channels/lonerbox/videos");
    requests++;
    return { ok: true, json: async () => [] };
  });

  const view = await mountRewind(t);
  assert.equal(requests, 1);
  for (const delay of [60, 120, 240, 480, 900, 900]) {
    const before = requests;
    await act(async () => t.mock.timers.tick(delay * 1000 - 1));
    assert.equal(requests, before, `retried before ${delay}s`);
    await act(async () => t.mock.timers.tick(1));
    assert.equal(requests, before + 1, `no retry at ${delay}s`);
  }

  await view.unmount();
  await act(async () => t.mock.timers.tick(900000));
  assert.equal(requests, 7);
});

test("recording discovery failures back off the same way", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  t.mock.method(console, "warn", () => {});
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return { ok: false, status: 503 };
  });

  await mountRewind(t);
  await act(async () => t.mock.timers.tick(60000));
  assert.equal(requests, 2);
  await act(async () => t.mock.timers.tick(60000));
  assert.equal(requests, 2, "retried again after only 60s");
  await act(async () => t.mock.timers.tick(60000));
  assert.equal(requests, 3);
});

test("a recording with an unreadable start time is reported and retried", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const warnings = t.mock.method(console, "warn", () => {});
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return {
      ok: true,
      json: async () => [
        recording(42, requests === 1 ? "yesterday" : "2026-12-01T17:00:00Z"),
      ],
    };
  });

  const view = await mountRewind(t);
  assert.equal(view.rewind().timeline, null);
  assert.equal(warnings.mock.callCount(), 1);
  assert.deepEqual(warnings.mock.calls[0].arguments.slice(1), ["yesterday"]);
  await act(async () => t.mock.timers.tick(60000));
  assert.equal(requests, 2);
  assert.notEqual(view.rewind().timeline, null);
});

test("rewind is skipped when Kick's player lacks a method it needs", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return { ok: true, json: async () => [recording(42)] };
  });
  const core = fakeCore();
  delete core.setPlaybackRate;
  const view = await mountRewind(t, { core });
  assert.equal(requests, 0);
  assert.equal(view.rewind().timeline, null);
});

test("while live, a new or ended broadcast replaces the timeline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const requested = [];
  t.mock.method(globalThis, "fetch", async () => {
    requested.push(requested.length);
    return { ok: true, json: async () => [recording(42), recording(43)] };
  });

  const view = await mountRewind(t);
  assert.equal(view.rewind().timeline.rewound, false);
  await view.render(43);
  assert.equal(requested.length, 2);
  assert.notEqual(view.rewind().timeline, null);

  await view.render(null);
  assert.equal(view.rewind().timeline, null);
  await act(async () => t.mock.timers.tick(900000));
  assert.equal(requested.length, 2);
});

test("a rewind stays on its broadcast when a new one starts", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return { ok: true, json: async () => [recording(42), recording(43)] };
  });

  const view = await mountRewind(t);
  await act(async () => view.rewind().seek(60));
  assert.deepEqual(view.core.calls, [
    ["load", "42.m3u8"],
    ["seek", 60],
  ]);
  await view.render(43);
  await view.render(null);
  assert.equal(requests, 1);
  assert.equal(view.rewind().timeline.rewound, true);
});

test("seeking by a step moves exactly that far from the current position", async (t) => {
  t.mock.timers.enable({
    apis: ["setTimeout", "setInterval", "Date"],
    now: Date.parse("2026-12-01T18:00:00Z"),
  });
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    json: async () => [recording(42)],
  }));

  const view = await mountRewind(t);
  const end = view.rewind().timeline.end;
  assert.equal(end, 3600 - 30);
  await act(async () => view.rewind().seekBy(-5));
  await act(async () => view.rewind().seekBy(-5));
  assert.deepEqual(view.core.calls.slice(1), [
    ["seek", end - 5],
    ["seek", end - 10],
  ]);
});
