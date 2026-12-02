import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { useQualitySelector } from "../src/controls/settings/useQualitySelector.js";

const QUALITIES = [
  { name: "480p", bitrate: 1427999 },
  { name: "1080p60", bitrate: 8871474 },
  { name: "720p60", bitrate: 3422999 },
];

function fakeCore(initialQualities) {
  const worker = new EventTarget();
  const calls = [];
  const core = {
    worker,
    calls,
    getQualities: () => initialQualities,
    setQuality: (quality) => calls.push(["setQuality", quality.name]),
    setAutoQualityMode: (auto) => calls.push(["setAutoQualityMode", auto]),
    emit(data) {
      const event = new Event("message");
      event.data = data;
      worker.dispatchEvent(event);
    },
  };
  return core;
}

async function mountSelector(t, core, savedQuality = null) {
  const dom = new JSDOM("<div id='root'></div>", {
    url: "https://player.kick.com/",
  });
  if (savedQuality)
    dom.window.localStorage.setItem(
      "kickstiny.preference.quality",
      savedQuality,
    );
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
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  const result = {};
  function Probe() {
    Object.assign(result, useQualitySelector(core));
    return null;
  }
  await act(async () => root.render(React.createElement(Probe)));
  return result;
}

const labels = (result) => result.qualityOptions.map((option) => option.value);

test("lists qualities the player announced before the controls mounted", async (t) => {
  const core = fakeCore(QUALITIES);
  const result = await mountSelector(t, core);

  assert.deepEqual(labels(result), [
    "auto",
    "best",
    "1080p60",
    "720p60",
    "480p",
  ]);
});

test("lists qualities from the player's message when none were loaded yet", async (t) => {
  const core = fakeCore([]);
  const result = await mountSelector(t, core);
  assert.deepEqual(labels(result), ["auto", "best"]);

  await act(async () =>
    core.emit({ type: 12, arg: { key: "qualities", value: QUALITIES } }),
  );

  assert.deepEqual(labels(result), [
    "auto",
    "best",
    "1080p60",
    "720p60",
    "480p",
  ]);
});

test("applies a saved quality from qualities that were already loaded", async (t) => {
  const core = fakeCore(QUALITIES);
  const result = await mountSelector(t, core, "720p60");

  assert.equal(result.selectedQuality.value, "720p60");
  assert.deepEqual(core.calls.slice(-2), [
    ["setAutoQualityMode", false],
    ["setQuality", "720p60"],
  ]);
});
