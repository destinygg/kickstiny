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

// Stands in for Kick's channel info and playback APIs. `kick.live` is the
// current broadcast's id, or null while offline.
function mockKick(t, kick) {
  const counts = { info: 0, playback: 0 };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/info")) {
      counts.info++;
      const livestream = kick.live && {
        id: kick.live,
        vod_id: `vod-${kick.live}`,
        start_time: kick.startTime?.(counts.info) ?? "2026-12-01 17:00:00",
      };
      return { ok: true, json: async () => ({ livestream }) };
    }
    counts.playback++;
    const vodId = url.match(/stream\/(.+)\/playback$/)[1];
    const dvr = kick.recording === false ? "" : `${vodId}.m3u8`;
    return { ok: true, json: async () => ({ playback_url: { dvr } }) };
  });
  return counts;
}

test("recording discovery backs off when no recording appears, up to 15 minutes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const counts = mockKick(t, { live: 42, recording: false });

  const view = await mountRewind(t);
  assert.equal(counts.playback, 1);
  for (const delay of [60, 120, 240, 480, 900, 900]) {
    const before = counts.playback;
    await act(async () => t.mock.timers.tick(delay * 1000 - 1));
    assert.equal(counts.playback, before, `retried before ${delay}s`);
    await act(async () => t.mock.timers.tick(1));
    assert.equal(counts.playback, before + 1, `no retry at ${delay}s`);
  }

  await view.unmount();
  await act(async () => t.mock.timers.tick(900000));
  assert.equal(counts.playback, 7);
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
  const counts = mockKick(t, {
    live: 42,
    startTime: (request) =>
      request === 1 ? "yesterday" : "2026-12-01T17:00:00Z",
  });

  const view = await mountRewind(t);
  assert.equal(view.rewind().timeline, null);
  assert.equal(warnings.mock.callCount(), 1);
  assert.deepEqual(warnings.mock.calls[0].arguments.slice(1), ["yesterday"]);
  await act(async () => t.mock.timers.tick(60000));
  assert.equal(counts.info, 2);
  assert.notEqual(view.rewind().timeline, null);
});

test("rewind is skipped when Kick's player lacks a method it needs", async (t) => {
  const counts = mockKick(t, { live: 42 });
  const core = fakeCore();
  delete core.setPlaybackRate;
  const view = await mountRewind(t, { core });
  assert.equal(counts.info, 0);
  assert.equal(view.rewind().timeline, null);
});

test("while live, a new or ended broadcast replaces the timeline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const kick = { live: 42 };
  const counts = mockKick(t, kick);

  const view = await mountRewind(t);
  assert.equal(view.rewind().timeline.rewound, false);
  kick.live = 43;
  await view.render(43);
  assert.equal(counts.playback, 2);
  assert.notEqual(view.rewind().timeline, null);

  kick.live = null;
  await view.render(null);
  assert.equal(view.rewind().timeline, null);
  await act(async () => t.mock.timers.tick(900000));
  assert.equal(counts.info, 2);
});

test("a rewind stays on its broadcast when a new one starts", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const kick = { live: 42 };
  const counts = mockKick(t, kick);

  const view = await mountRewind(t);
  await act(async () => view.rewind().seek(60));
  assert.deepEqual(view.core.calls, [
    ["load", "vod-42.m3u8"],
    ["seek", 60],
  ]);
  kick.live = 43;
  await view.render(43);
  kick.live = null;
  await view.render(null);
  assert.equal(counts.info, 1);
  assert.equal(view.rewind().timeline.rewound, true);
});

test("seeking by a step moves exactly that far from the current position", async (t) => {
  t.mock.timers.enable({
    apis: ["setTimeout", "setInterval", "Date"],
    now: Date.parse("2026-12-01T18:00:00Z"),
  });
  mockKick(t, { live: 42 });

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
