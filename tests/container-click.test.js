import assert from "node:assert/strict";
import test from "node:test";
import React, { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { useContainerClick } from "../src/controls/container/useContainerClick.js";

async function mountContainer(t, { clickToPlayPause = true } = {}) {
  const dom = new JSDOM("<div id='root'></div>");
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

  const counts = { playPause: 0, show: 0 };
  let handlers;
  function ContainerProbe() {
    const barRef = useRef(null);
    handlers = useContainerClick({
      barRef,
      clickToPlayPause,
      onPlayPause: () => counts.playPause++,
      showControls: () => counts.show++,
    });
    return React.createElement(
      "div",
      {
        id: "container",
        onPointerDownCapture: handlers.onPointerDownCapture,
        onClick: handlers.onClick,
      },
      React.createElement("div", { id: "video" }),
      React.createElement(
        "div",
        { ref: barRef, id: "bar" },
        React.createElement("button", { id: "settings" }),
      ),
    );
  }
  await act(async () => root.render(React.createElement(ContainerProbe)));

  const dispatch = (id, type, Event) =>
    act(async () =>
      document
        .getElementById(id)
        .dispatchEvent(new Event(type, { bubbles: true })),
    );
  return {
    counts,
    // jsdom has no PointerEvent; only the type matters here.
    click: async (id) => {
      await dispatch(id, "pointerdown", window.Event);
      await dispatch(id, "click", window.MouseEvent);
    },
    setMenuOpen: (open) => handlers.setMenuOpen(open),
  };
}

test("clicking the video toggles playback", async (t) => {
  const view = await mountContainer(t);
  await view.click("video");
  assert.equal(view.counts.playPause, 1);
  assert.equal(view.counts.show, 1);
});

test("clicking the video to close the settings menu leaves playback alone", async (t) => {
  const view = await mountContainer(t);
  view.setMenuOpen(true);
  // The menu closes on pointerdown, before the click arrives.
  await view.click("video");
  assert.equal(view.counts.playPause, 0);
  assert.equal(view.counts.show, 1);
});

test("the click after the menu closed toggles playback again", async (t) => {
  const view = await mountContainer(t);
  view.setMenuOpen(true);
  await view.click("video");
  view.setMenuOpen(false);
  await view.click("video");
  assert.equal(view.counts.playPause, 1);
});

test("clicks in the bar never toggle playback", async (t) => {
  const view = await mountContainer(t);
  await view.click("settings");
  view.setMenuOpen(true);
  await view.click("settings");
  assert.equal(view.counts.playPause, 0);
  assert.equal(view.counts.show, 0);
});

test("with click to play off, clicking the video only shows the controls", async (t) => {
  const view = await mountContainer(t, { clickToPlayPause: false });
  await view.click("video");
  assert.equal(view.counts.playPause, 0);
  assert.equal(view.counts.show, 1);
});
