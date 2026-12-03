import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";

register("./jsx-loader.js", import.meta.url);
const { default: RewindControls } =
  await import("../src/controls/rewind/RewindControls.jsx");

async function mountTimeline(t, timeline) {
  const dom = new JSDOM("<div id='root'></div>");
  // jsdom lacks pointer capture and ResizeObserver, which Radix's slider uses.
  const captured = new WeakSet();
  Object.assign(dom.window.Element.prototype, {
    setPointerCapture() {
      captured.add(this);
    },
    hasPointerCapture() {
      return captured.has(this);
    },
    releasePointerCapture() {
      captured.delete(this);
    },
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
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

  const calls = [];
  const props = {
    error: null,
    seek: (seconds) => calls.push(["seek", seconds]),
    seekBy: (delta) => calls.push(["seekBy", delta]),
    goLive: () => calls.push(["goLive"]),
  };
  const render = (timeline) =>
    act(async () =>
      root.render(React.createElement(RewindControls, { ...props, timeline })),
    );
  await render(timeline);

  const thumb = () => document.querySelector("[role='slider']");
  const slider = () => document.querySelector(".rewind-controls__slider");
  const track = () => document.querySelector(".slider__track");
  const dispatch = (target, type, options = {}) =>
    act(async () =>
      target.dispatchEvent(
        new window.MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          ...options,
        }),
      ),
    );
  const press = (target, key, options = {}) =>
    act(async () =>
      target.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
          ...options,
        }),
      ),
    );
  const dragging = () =>
    slider().classList.contains("rewind-controls__slider--dragging");
  return { calls, render, thumb, track, dispatch, press, dragging };
}

const rewound = { end: 600, position: 122.5, rewound: true };

test("timeline keys step exactly from the playback position", async (t) => {
  const view = await mountTimeline(t, rewound);
  await view.press(view.thumb(), "ArrowLeft");
  await view.press(view.thumb(), "ArrowUp");
  await view.press(view.thumb(), "ArrowRight", { shiftKey: true });
  await view.press(view.thumb(), "PageDown");
  await view.press(view.thumb(), "PageUp", { shiftKey: true });
  assert.deepEqual(view.calls, [
    ["seekBy", -5],
    ["seekBy", 5],
    ["seekBy", 50],
    ["seekBy", -50],
    ["seekBy", 50],
  ]);

  // Home and End still jump to either end of the timeline.
  view.calls.length = 0;
  await view.press(view.thumb(), "End");
  await view.press(view.thumb(), "Home");
  assert.deepEqual(view.calls, [
    ["seek", 600],
    ["seek", 0],
  ]);
});

test("pressing the thumb without moving it does not seek", async (t) => {
  const view = await mountTimeline(t, rewound);
  await view.dispatch(view.thumb(), "pointerdown");
  assert.equal(view.dragging(), true);
  // Playback advances during the press.
  await view.render({ ...rewound, position: 123.5 });
  await view.dispatch(view.thumb(), "pointerup");
  assert.deepEqual(view.calls, []);
  assert.equal(view.dragging(), false);
});

test("pressing the track seeks to where it was pressed", async (t) => {
  const view = await mountTimeline(t, rewound);
  // jsdom has no layout, so every press lands at the start of the timeline.
  await view.dispatch(view.track(), "pointerdown");
  await view.dispatch(view.track(), "pointerup");
  assert.deepEqual(view.calls, [["seek", 0]]);
});

test("a right-click or Ctrl+click does not start dragging", async (t) => {
  const view = await mountTimeline(t, rewound);
  await view.dispatch(view.track(), "pointerdown", { button: 2 });
  assert.equal(view.dragging(), false);
  await view.dispatch(view.track(), "pointerdown", { ctrlKey: true });
  assert.equal(view.dragging(), false);
  await view.dispatch(view.track(), "pointerup");
  assert.deepEqual(view.calls, []);
});

test("losing the pointer capture ends a press whose release never came", async (t) => {
  const view = await mountTimeline(t, rewound);
  await view.dispatch(view.track(), "pointerdown");
  assert.equal(view.dragging(), true);
  await view.dispatch(view.track(), "lostpointercapture");
  assert.equal(view.dragging(), false);
});

test("the hover bubble's arrow stays under it at either end of the timeline", async (t) => {
  await mountTimeline(t, rewound);
  const slider = document.querySelector(".rewind-controls__slider");
  slider.getBoundingClientRect = () => ({ left: 0, width: 300 });
  const hoverAt = (clientX) =>
    act(async () =>
      slider.dispatchEvent(
        new window.PointerEvent("pointermove", {
          bubbles: true,
          pointerType: "mouse",
          clientX,
        }),
      ),
    );
  const bubble = () => document.querySelector(".rewind-controls__hover");

  // The bubble is measured once it exists; jsdom has no layout, so fake it.
  await hoverAt(150);
  Object.defineProperty(bubble(), "offsetWidth", { value: 60 });
  const placement = () => [
    bubble().style.left,
    bubble().style.getPropertyValue("--arrow-offset"),
  ];

  await hoverAt(150);
  assert.deepEqual(placement(), ["150px", "0px"]);
  // At either end the bubble overhangs the slider, keeping its arrow 11px
  // (half its width plus the corner radius) inside the bubble's edge.
  await hoverAt(0);
  assert.deepEqual(placement(), ["19px", "-19px"]);
  await hoverAt(300);
  assert.deepEqual(placement(), ["281px", "19px"]);
});
