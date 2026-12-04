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
      await this.report("state", "Ready");
    },
    async report(key, value) {
      await act(() => {
        core.worker.dispatchEvent(
          new MessageEvent("message", { data: { arg: { key, value } } }),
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

// Kick sets the player to 60% and unmutes it when the page narrows to 768px
// or less, e.g. when the window is dragged to a monitor with other scaling.
test("a volume reset by Kick is undone", async (t) => {
  const player = await mountControls(t, { savedVolume: 20 });
  await player.ready();
  player.core.setVolume.mock.resetCalls();

  await player.report("volume", 0.6000000238418579);

  assert.deepEqual(player.core.setVolume.mock.calls[0].arguments, [0.2]);
  assert.equal(player.controls.volume, 20);
});

test("the player echoing the current volume leaves it alone", async (t) => {
  const player = await mountControls(t, { savedVolume: 20 });
  await player.ready();
  await act(() => player.controls.handleVolumeChange(37));
  player.core.setVolume.mock.resetCalls();

  await player.report("volume", 0.3700000047683716);

  assert.equal(player.core.setVolume.mock.callCount(), 0);
});

test("volume reports before Ready leave the player alone", async (t) => {
  const player = await mountControls(t, { savedVolume: 20 });

  await player.report("volume", 0.6);

  assert.equal(player.core.setVolume.mock.callCount(), 0);
});

test("an unmute by Kick is undone", async (t) => {
  const player = await mountControls(t, { savedVolume: 20 });
  await player.ready();
  await act(() => player.controls.handleMuteToggle());
  player.core.setMuted.mock.resetCalls();

  await player.report("muted", false);

  assert.deepEqual(player.core.setMuted.mock.calls[0].arguments, [true]);
  assert.equal(player.controls.isMuted, true);
  assert.equal(player.controls.volume, 0);
});

test("a mute forced by the player is shown and kept", async (t) => {
  const player = await mountControls(t, { savedVolume: 20 });
  await player.ready();
  player.core.setMuted.mock.resetCalls();

  await player.report("muted", true);
  assert.equal(player.controls.isMuted, true);

  await player.report("muted", false);
  assert.deepEqual(player.core.setMuted.mock.calls[0].arguments, [true]);
  assert.equal(player.controls.isMuted, true);
});

test("a stale muted echo after unmuting is ignored", async (t) => {
  const player = await mountControls(t, { savedVolume: 20 });
  let playerMuted = false;
  player.core.isMuted = () => playerMuted;
  player.core.setMuted.mock.mockImplementation((muted) => {
    playerMuted = muted;
  });
  await player.ready();
  await act(() => player.controls.handleMuteToggle());
  await act(() => player.controls.handleMuteToggle());
  player.core.setMuted.mock.resetCalls();

  await player.report("muted", true);
  await player.report("muted", false);

  assert.equal(player.core.setMuted.mock.callCount(), 0);
  assert.equal(player.controls.isMuted, false);
  assert.equal(player.controls.volume, 20);
});
