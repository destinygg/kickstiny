import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import {
  createRewindPlayer,
  SEEK_STEP,
  timelineMax,
  recordingDuration,
} from "../src/controls/rewind/player.js";
import { fetchCurrentRecording } from "../src/utils/api.js";

function fakeCore() {
  const emitter = new EventEmitter();
  const calls = [];
  return {
    emitter: { emitter },
    calls,
    duration: Infinity,
    position: 0,
    state: "Playing",
    paused: false,
    seeking: false,
    playbackRate: 1,
    addEventListener: (event, listener) => emitter.on(event, listener),
    removeEventListener: (event, listener) => emitter.off(event, listener),
    getDuration() {
      return this.duration;
    },
    getPosition() {
      return this.position;
    },
    getState() {
      return this.state;
    },
    isPaused() {
      return this.paused;
    },
    isSeeking() {
      return this.seeking;
    },
    setPlaybackRate(rate) {
      this.playbackRate = rate;
      calls.push(["rate", rate]);
    },
    load: (source) => calls.push(["load", source]),
    seekTo(seconds) {
      this.seeking = true;
      calls.push(["seek", seconds]);
    },
    play: () => calls.push(["play"]),
  };
}

test("live playback leaves native listeners and their updates untouched", () => {
  const core = fakeCore();
  const emitter = core.emitter.emitter;
  const received = [];
  emitter.on("Ended", function (...args) {
    received.push([this, args]);
  });
  emitter.on("Ended", assert.fail);
  const ended = emitter.rawListeners("Ended");
  const player = createRewindPlayer(
    core,
    "recording",
    assert.fail,
    assert.fail,
  );
  assert.deepEqual(emitter.rawListeners("Ended"), ended);
  assert.equal(emitter.listenerCount("PlayerError"), 0);
  assert.equal(emitter.listenerCount("PlayerSeekCompleted"), 0);
  emitter.off("Ended", assert.fail);
  let once = 0;
  emitter.once("Ended", () => once++);
  emitter.emit("Ended", "reason", 123);
  emitter.emit("Ended", "again");
  assert.deepEqual(received, [
    [emitter, ["reason", 123]],
    [emitter, ["again"]],
  ]);
  assert.equal(once, 1);
  assert.equal(player.rewound, false);
  const remaining = emitter.rawListeners("Ended");
  player.dispose();
  assert.deepEqual(emitter.rawListeners("Ended"), remaining);
});

test("first seek takes over the current Ended handlers before loading once", () => {
  const core = fakeCore();
  const emitter = core.emitter.emitter;
  const errors = [];
  emitter.on("Ended", assert.fail);
  const player = createRewindPlayer(core, "recording", assert.fail, (error) =>
    errors.push(error),
  );
  emitter.off("Ended", assert.fail);
  let offline = 0;
  const nativeEnded = () => offline++;
  emitter.on("Ended", nativeEnded);
  core.load = (source) => {
    assert.equal(emitter.rawListeners("Ended").includes(nativeEnded), false);
    assert.equal(emitter.listenerCount("Ended"), 1);
    core.calls.push(["load", source]);
  };
  player.seek(60, 300);
  player.seek(90, 300);
  assert.equal(player.rewound, true);
  assert.deepEqual(core.calls, [
    ["load", "recording"],
    ["seek", 60],
    ["play"],
    ["seek", 90],
    ["play"],
  ]);
  assert.deepEqual(errors, [null, null]);
  player.dispose();
  assert.deepEqual(emitter.rawListeners("Ended"), [nativeEnded]);
  emitter.emit("Ended");
  assert.equal(offline, 1);
});

test("seeks to the timeline end return live, using the recording duration or the fallback", () => {
  for (const [duration, last] of [
    [120, 120],
    [Infinity, 150],
    [2 ** 30, 150],
    [NaN, 150],
    [0, 150],
  ]) {
    const core = fakeCore();
    let live = 0;
    const player = createRewindPlayer(
      core,
      "recording",
      () => live++,
      () => {},
    );
    player.seek(0, 150);
    core.duration = duration;
    assert.equal(player.seek(last - 3, 150), true);
    assert.deepEqual(core.calls.at(-2), ["seek", last - 3]);
    assert.equal(player.seek(-30, 150), true);
    assert.deepEqual(core.calls.at(-2), ["seek", 0]);

    const calls = core.calls.length;
    assert.equal(player.seek(last - 1, 150), false);
    assert.equal(player.seek(180, 150), false);
    assert.equal(live, 1);
    assert.deepEqual(core.calls.slice(calls), [["rate", 1]]);
    player.dispose();
  }
  assert.equal(recordingDuration(120), 120);
  assert.equal(recordingDuration(-1), null);
});

test("invalid seek targets do not load or start replay", () => {
  const core = fakeCore();
  const player = createRewindPlayer(
    core,
    "recording",
    assert.fail,
    assert.fail,
  );
  player.seek(NaN, 150);
  player.seek(Infinity, Infinity);
  assert.deepEqual(core.calls, []);
  assert.equal(player.rewound, false);
  player.dispose();
});

test("seeking to the timeline end while live stays on the live source", () => {
  const core = fakeCore();
  const player = createRewindPlayer(
    core,
    "recording",
    assert.fail,
    assert.fail,
  );
  assert.equal(player.seek(150, 150), false);
  assert.equal(player.seek(149, 150), false);
  assert.deepEqual(core.calls, []);
  assert.equal(player.rewound, false);
  player.dispose();
});

test("seeking preserves a paused player", () => {
  const core = fakeCore();
  core.paused = true;
  const player = createRewindPlayer(core, "recording", assert.fail, () => {});
  player.seek(60, 300);
  player.seek(90, 300);
  assert.deepEqual(core.calls, [
    ["load", "recording"],
    ["seek", 60],
    ["seek", 90],
  ]);
  player.dispose();
});

test("recording end returns to live without triggering Kick's offline handler", () => {
  const core = fakeCore();
  let offline = 0;
  let live = 0;
  core.emitter.emitter.on("Ended", () => offline++);
  const player = createRewindPlayer(
    core,
    "recording",
    () => live++,
    () => {},
  );
  player.seek(60, 300);
  player.setPlaybackRate(2);
  core.emitter.emitter.emit("Ended");
  core.emitter.emitter.emit("Ended");
  assert.equal(live, 1);
  assert.equal(offline, 0);
  assert.equal(core.playbackRate, 1);
  assert.deepEqual(core.calls.slice(-2), [
    ["rate", 2],
    ["rate", 1],
  ]);
  player.dispose();
});

test("speed is replay-only, preserves pause, and resets before returning live", () => {
  const core = fakeCore();
  const player = createRewindPlayer(
    core,
    "recording",
    () => {
      assert.equal(core.playbackRate, 1);
      core.calls.push(["reload"]);
    },
    () => {},
  );
  player.setPlaybackRate(2);
  assert.deepEqual(core.calls, []);

  core.paused = true;
  player.seek(60, 300);
  core.calls.length = 0;
  player.setPlaybackRate(1.5);
  assert.deepEqual(core.calls, [["rate", 1.5]]);
  assert.equal(core.paused, true);

  player.goLive();
  player.setPlaybackRate(2);
  player.goLive();
  assert.deepEqual(core.calls, [["rate", 1.5], ["rate", 1], ["reload"]]);
  player.dispose();
});

test("catching up at increased speed resets to normal and returns live once", () => {
  const core = fakeCore();
  core.duration = 300;
  let live = 0;
  const player = createRewindPlayer(
    core,
    "recording",
    () => {
      assert.equal(core.playbackRate, 1);
      live++;
    },
    () => {},
  );
  player.seek(60, 300);
  core.seeking = false;
  player.setPlaybackRate(2);
  core.position = 297;
  player.checkCatchUp();
  assert.equal(live, 0);
  core.position = 298;
  player.checkCatchUp();
  player.checkCatchUp();
  assert.equal(live, 1);
  assert.deepEqual(core.calls.slice(-2), [
    ["rate", 2],
    ["rate", 1],
  ]);
  player.dispose();
});

test("catch-up waits for seeks and active playback with a known duration", () => {
  const core = fakeCore();
  core.duration = 300;
  core.position = 300;
  const player = createRewindPlayer(core, "recording", assert.fail, () => {});
  player.checkCatchUp(); // Still viewing the live source.
  player.seek(60, 300);
  player.checkCatchUp(); // Live position can linger while the recording loads.
  core.position = 60;
  core.seeking = false;
  player.checkCatchUp();

  core.position = 300;
  player.seek(30, 300);
  player.checkCatchUp(); // A backward seek must not jump back to live.
  core.seeking = false;
  core.seekTo(20); // IVS can also receive seeks outside this controller.
  player.checkCatchUp();
  core.seeking = false;
  core.paused = true;
  player.checkCatchUp();
  core.paused = false;
  core.state = "Buffering";
  player.checkCatchUp();
  core.state = "Playing";
  // Without a known duration, the timeline's estimated end stands in for it.
  for (const duration of [Infinity, 2 ** 30, NaN, 0]) {
    core.duration = duration;
    player.checkCatchUp(400);
  }
  player.dispose();
});

test("without a known duration, catching up to the estimated end returns live", () => {
  const core = fakeCore();
  let live = 0;
  const player = createRewindPlayer(
    core,
    "recording",
    () => live++,
    () => {},
  );
  player.seek(60, 300);
  core.seeking = false;
  core.position = 297;
  player.checkCatchUp(300);
  assert.equal(live, 0);
  core.position = 298;
  player.checkCatchUp(300);
  assert.equal(live, 1);
});

test("recording errors are reported only during replay", () => {
  const core = fakeCore();
  const errors = [];
  let nativeErrors = 0;
  core.emitter.emitter.on("PlayerError", () => nativeErrors++);
  const player = createRewindPlayer(core, "recording", assert.fail, (error) =>
    errors.push(error),
  );
  core.emitter.emitter.emit("PlayerError");
  assert.deepEqual(errors, []);
  player.seek(60, 300);
  core.emitter.emitter.emit("PlayerError");
  assert.deepEqual(errors, [null, "Recording unavailable."]);
  assert.equal(nativeErrors, 2);
  player.dispose();
});

test("dispose after replay restores listener identities, order, and once semantics", () => {
  const core = fakeCore();
  const emitter = core.emitter.emitter;
  let once = 0;
  emitter.on("Ended", () => {});
  emitter.once("Ended", () => once++);
  emitter.on("Ended", () => {});
  emitter.on("PlayerError", () => {});
  emitter.on("PlayerSeekCompleted", () => {});
  const ended = emitter.rawListeners("Ended");
  const errors = emitter.rawListeners("PlayerError");
  const seeks = emitter.rawListeners("PlayerSeekCompleted");
  const player = createRewindPlayer(core, "recording", assert.fail, () => {});
  player.seek(60, 300);
  assert.deepEqual(emitter.rawListeners("PlayerSeekCompleted"), seeks);
  player.dispose();
  assert.deepEqual(emitter.rawListeners("Ended"), ended);
  assert.deepEqual(emitter.rawListeners("PlayerError"), errors);
  assert.deepEqual(emitter.rawListeners("PlayerSeekCompleted"), seeks);
  emitter.emit("Ended");
  emitter.emit("Ended");
  assert.equal(once, 1);
});

// Stands in for Kick's channel info and playback APIs.
function fakeKick(
  t,
  { livestream, dvr = "recording.m3u8", playbackStatus = 200 },
) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/info"))
      return { ok: true, json: async () => ({ livestream }) };
    return {
      ok: playbackStatus === 200,
      status: playbackStatus,
      json: async () => ({ playback_url: { dvr, live: "live.m3u8" } }),
    };
  });
  return requests;
}

const broadcast = {
  id: 42,
  vod_id: "01a23293-e150-7ea5-aff8-88a9b27281ef",
  start_time: "2026-12-01 17:08:02",
};

test("recording discovery asks Kick's playback API for the broadcast's DVR stream", async (t) => {
  const requests = fakeKick(t, { livestream: broadcast });
  const signal = new AbortController().signal;
  assert.deepEqual(await fetchCurrentRecording("lonerbox", 42, signal), {
    source: "recording.m3u8",
    start_time: "2026-12-01 17:08:02",
  });
  assert.deepEqual(
    requests.map(({ url }) => url),
    [
      "https://kick.com/api/v2/channels/lonerbox/info",
      "https://web.kick.com/api/v1/stream/01a23293-e150-7ea5-aff8-88a9b27281ef/playback",
    ],
  );
  assert.equal(requests[0].options.cache, "no-store");
  for (const { options } of requests) assert.equal(options.signal, signal);
  assert.equal(requests[1].options.method, "POST");
  assert.deepEqual(JSON.parse(requests[1].options.body), {
    video_player: { player: {} },
    video_session: {},
    user_session: {},
  });
});

test("recording discovery finds nothing for another broadcast or without a recording", async (t) => {
  for (const options of [
    { livestream: null },
    { livestream: { ...broadcast, id: 41 } },
    { livestream: { ...broadcast, vod_id: null } },
    { livestream: broadcast, dvr: "" },
  ]) {
    t.mock.restoreAll();
    fakeKick(t, options);
    assert.equal(await fetchCurrentRecording("lonerbox", 42), null);
  }
});

test("recording discovery reports failed HTTP requests", async (t) => {
  fakeKick(t, { livestream: broadcast, playbackStatus: 403 });
  await assert.rejects(
    fetchCurrentRecording("lonerbox", 42),
    /Recording request failed: 403/,
  );
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => ({ ok: false, status: 503 }));
  await assert.rejects(
    fetchCurrentRecording("lonerbox", 42),
    /Failed to fetch channel info: 503/,
  );
});

// Mirrors Radix Slider's snapping: round to the step grid from min, then clamp.
const snap = (value, max) =>
  Math.min(max, Math.max(0, Math.round(value / SEEK_STEP) * SEEK_STEP));

test("one snapped step back from live leaves the live edge", () => {
  for (const end of [600, 600.4, 602, 602.4, 602.6, 7203.9, 7204.99]) {
    const core = fakeCore();
    const player = createRewindPlayer(core, "recording", assert.fail, () => {});
    const max = timelineMax(end);
    const target = snap(end - SEEK_STEP, max);
    assert.equal(player.seek(target, end), true, `end ${end}`);
    assert.equal(player.rewound, true);
  }
});

test("dragging to the far right returns live whatever the timeline end", () => {
  for (const end of [600, 600.4, 602, 602.4, 602.6, 7203.9]) {
    const core = fakeCore();
    core.duration = end;
    let wentLive = 0;
    const player = createRewindPlayer(
      core,
      "recording",
      () => wentLive++,
      () => {},
    );
    player.seek(100, end);
    const max = timelineMax(end);
    assert.ok(max >= end);
    assert.equal(player.seek(snap(max, max), end), false, `end ${end}`);
    assert.equal(wentLive, 1, `end ${end}`);
  }
});

test("dragging to the far right returns live after the recording grew", () => {
  const core = fakeCore();
  core.duration = 600;
  let live = 0;
  const player = createRewindPlayer(
    core,
    "recording",
    () => live++,
    () => {},
  );
  player.seek(100, 600);
  // The timeline was drawn at the last tick; a segment has arrived since.
  core.duration = 606;
  assert.equal(player.seek(timelineMax(600), 600), false);
  assert.equal(live, 1);
});

test("a seek aimed past the recording's real end steps back instead of returning live", () => {
  const core = fakeCore();
  const player = createRewindPlayer(core, "recording", assert.fail, () => {});
  // From live, the end is an estimate; the recording turns out to be shorter.
  assert.equal(player.seek(995, 1000), true);
  core.seeking = false;
  core.duration = 970;
  core.position = 970;
  player.checkCatchUp(1000);
  assert.deepEqual(core.calls.slice(-2), [["seek", 970 - SEEK_STEP], ["play"]]);

  core.seeking = false;
  core.position = 965;
  player.checkCatchUp(1000);
  assert.equal(player.rewound, true);
  player.dispose();
});

test("a seek inside the recording is left alone once its duration is known", () => {
  const core = fakeCore();
  const player = createRewindPlayer(core, "recording", assert.fail, () => {});
  player.seek(900, 1000);
  core.seeking = false;
  core.duration = 970;
  core.position = 900;
  const calls = core.calls.length;
  player.checkCatchUp(1000);
  assert.equal(core.calls.length, calls);
  player.dispose();
});

// Plays the recording for `seconds` checks, moving `rate` seconds per check.
function play(player, core, seconds, rate, fallbackEnd) {
  for (let i = 0; i < seconds; i++) {
    core.position += rate;
    player.checkCatchUp(fallbackEnd);
  }
}

test("stalling near the end of the recording counts as caught up", () => {
  const core = fakeCore();
  core.duration = 1000;
  let live = 0;
  const player = createRewindPlayer(
    core,
    "recording",
    () => live++,
    () => {},
  );
  player.seek(950, 1000);
  core.seeking = false;
  core.position = 950;
  // Catching up at 2× until the player stops short of the end.
  play(player, core, 20, 2, 1000);
  assert.equal(core.position, 990);
  core.state = "Buffering";
  play(player, core, 4, 0, 1000);
  assert.equal(live, 0);
  play(player, core, 1, 0, 1000);
  assert.equal(live, 1);
});

test("stalls far from the end, or just after a seek, do not return live", () => {
  const core = fakeCore();
  core.duration = 1000;
  const player = createRewindPlayer(core, "recording", assert.fail, () => {});
  player.seek(100, 1000);
  core.seeking = false;
  core.position = 100;
  core.state = "Buffering";
  play(player, core, 30, 0, 1000);

  // A seek near the end may take a while to load.
  player.seek(990, 1000);
  core.seeking = false;
  core.position = 990;
  play(player, core, 10, 0, 1000);
  assert.equal(player.rewound, true);
  player.dispose();
});

test("Ended listeners Kick adds during replay are held back, then restored once", () => {
  const core = fakeCore();
  const emitter = core.emitter.emitter;
  let offline = 0;
  const original = () => offline++;
  emitter.on("Ended", original);
  let live = 0;
  const player = createRewindPlayer(
    core,
    "recording",
    () => live++,
    () => {},
  );
  player.seek(60, 300);
  // Kick re-subscribes after the recording loads, with a new and the old one.
  const resubscribed = () => offline++;
  emitter.on("Ended", resubscribed);
  emitter.on("Ended", original);
  core.seeking = false;
  player.checkCatchUp(300);
  emitter.emit("Ended");
  assert.equal(live, 1);
  assert.equal(offline, 0);

  player.dispose();
  assert.deepEqual(emitter.rawListeners("Ended"), [original, resubscribed]);
});

test("a failure to reset the speed still returns live, once", () => {
  const core = fakeCore();
  let reloads = 0;
  const player = createRewindPlayer(
    core,
    "recording",
    () => reloads++,
    () => {},
  );
  player.seek(60, 300);
  core.setPlaybackRate = () => {
    throw new Error("player error");
  };
  const warn = console.warn;
  console.warn = () => {};
  try {
    player.goLive();
    player.goLive();
  } finally {
    console.warn = warn;
  }
  assert.equal(reloads, 1);
});
