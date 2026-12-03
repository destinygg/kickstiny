import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { useVolumeControl } from "../src/controls/volume/useVolumeControl.js";

async function mountControls(t, { savedVolume, muted = false } = {}) {
  const dom = new JSDOM("<div id='root'></div>", {
    url: muted
      ? "https://player.kick.com/destiny?muted=true"
      : "https://player.kick.com/destiny",
  });
  if (savedVolume !== undefined) {
    dom.window.localStorage.setItem("kickstiny.preference.volume", savedVolume);
  }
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

  const core = {
    worker: new EventTarget(),
    setVolume: t.mock.fn(),
    setMuted: t.mock.fn(),
  };
  const root = createRoot(document.getElementById("root"));
  let controls;

  function Probe() {
    controls = useVolumeControl(core);
    return null;
  }

  t.after(async () => {
    await act(() => root.unmount());
    dom.window.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  await act(() => root.render(React.createElement(Probe)));

  return {
    core,
    get controls() {
      return controls;
    },
    async ready() {
      await act(() => {
        core.worker.dispatchEvent(
          new MessageEvent("message", {
            data: { arg: { key: "state", value: "Ready" } },
          }),
        );
      });
    },
  };
}

for (const savedVolume of [100, 37, 0, undefined]) {
  test(`Ready applies ${savedVolume ?? "the default"} volume to the player`, async (t) => {
    const player = await mountControls(t, { savedVolume });
    const expectedVolume = savedVolume ?? 100;
    assert.equal(player.controls.volume, expectedVolume);

    await player.ready();

    assert.equal(player.core.setVolume.mock.callCount(), 1);
    assert.deepEqual(player.core.setVolume.mock.calls[0].arguments, [
      expectedVolume / 100,
    ]);
    assert.deepEqual(player.core.setMuted.mock.calls[0].arguments, [
      expectedVolume === 0,
    ]);
    assert.equal(player.controls.isMuted, expectedVolume === 0);
  });
}

test("Ready restores volume while respecting muted=true", async (t) => {
  const player = await mountControls(t, { savedVolume: 73, muted: true });

  await player.ready();

  assert.deepEqual(player.core.setVolume.mock.calls[0].arguments, [0.73]);
  assert.deepEqual(player.core.setMuted.mock.calls[0].arguments, [true]);
  assert.equal(player.controls.isMuted, true);
});

test("requesting the current slider volume leaves the player alone", async (t) => {
  const player = await mountControls(t, { savedVolume: 100 });
  await player.ready();
  player.core.setVolume.mock.resetCalls();
  player.core.setMuted.mock.resetCalls();

  await act(() => player.controls.handleVolumeChange(100));

  assert.equal(player.core.setVolume.mock.callCount(), 0);
  assert.equal(player.core.setMuted.mock.callCount(), 0);
});

test("later Ready events leave the adjusted volume alone", async (t) => {
  const player = await mountControls(t, { savedVolume: 100 });
  await player.ready();
  await act(() => player.controls.handleVolumeChange(42));
  player.core.setVolume.mock.resetCalls();
  player.core.setMuted.mock.resetCalls();

  await player.ready();

  assert.equal(player.controls.volume, 42);
  assert.equal(player.core.setVolume.mock.callCount(), 0);
  assert.equal(player.core.setMuted.mock.callCount(), 0);
});
