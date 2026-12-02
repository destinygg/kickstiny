import assert from "node:assert/strict";
import test from "node:test";
import React, { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { useKeyboardControls } from "../src/controls/bar/useKeyboardControls.js";

async function mountKeyboard(t) {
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

  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  const handlers = {
    onPlayPause: record("playPause"),
    onMuteToggle: record("mute"),
    onFullscreenToggle: record("fullscreen"),
    onSeekBy: record("seekBy"),
    showControls: record("show"),
  };
  function KeyboardProbe() {
    const barRef = useRef(null);
    useKeyboardControls({ ...handlers, barRef, container: null });
    return React.createElement(
      "div",
      { ref: barRef, id: "bar" },
      // Stands in for a Radix slider, which marks the keys it handles.
      React.createElement("span", {
        id: "slider",
        tabIndex: 0,
        onKeyDown: (event) => {
          if (event.key.startsWith("Arrow")) event.preventDefault();
        },
      }),
      React.createElement(
        "div",
        { "data-radix-menu-content": "" },
        React.createElement("div", { id: "menu-item", tabIndex: -1 }),
      ),
    );
  }
  await act(async () => root.render(React.createElement(KeyboardProbe)));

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
  const byId = (id) => document.getElementById(id);
  return { calls, press, byId };
}

test("arrow keys elsewhere on the page seek by a step, unless modified", async (t) => {
  const view = await mountKeyboard(t);
  await view.press(document.body, "ArrowLeft");
  await view.press(document.body, "ArrowRight");
  await view.press(document.body, "ArrowLeft", { altKey: true });
  await view.press(document.body, "ArrowRight", { metaKey: true });
  assert.deepEqual(view.calls, [
    ["show"],
    ["seekBy", -5],
    ["show"],
    ["seekBy", 5],
  ]);
});

test("keys a control in the bar handled only reveal the bar", async (t) => {
  const view = await mountKeyboard(t);
  await view.press(view.byId("slider"), "ArrowLeft");
  assert.deepEqual(view.calls, [["show"]]);
});

test("arrow keys in the settings menu do not seek", async (t) => {
  const view = await mountKeyboard(t);
  await view.press(view.byId("menu-item"), "ArrowLeft");
  await view.press(view.byId("menu-item"), "ArrowRight");
  assert.deepEqual(view.calls, []);

  // The menu renders into the page body if it opens before the bar exists.
  const menu = document.createElement("div");
  menu.setAttribute("data-radix-menu-content", "");
  document.body.append(menu);
  await view.press(menu, "ArrowRight");
  assert.deepEqual(view.calls, []);
});

test("shortcuts still work when another script on the page cancelled the key", async (t) => {
  const view = await mountKeyboard(t);
  document.body.addEventListener("keydown", (event) => event.preventDefault());
  await view.press(document.body, " ");
  await view.press(document.body, "m");
  assert.deepEqual(view.calls, [["show"], ["playPause"], ["show"], ["mute"]]);
});
