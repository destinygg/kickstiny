// How close to the end of the recording counts as caught up with live.
const LIVE_EDGE = 2;

// Timeline step in seconds, for arrow keys and dragging. It must exceed
// 2 × LIVE_EDGE: dragging snaps to this grid, so one step back from live can
// land as little as half a step behind, which must still be outside LIVE_EDGE.
export const SEEK_STEP = 5;

// A recording that is still growing can stall short of its end: the player may
// hold back from the newest segments, and without a known duration the end is
// only an estimate. Buffering this close to the end, without moving, for
// STALL_CHECKS checks in a row therefore also counts as caught up. Stalls in the
// first SEEK_GRACE checks after a seek don't count, as the seek may still be
// loading.
const STALL_WINDOW = 60;
const STALL_CHECKS = 5;
const SEEK_GRACE = 10;

// The slider snaps every value, including its max, to the step grid. Rounding
// the max up keeps "dragged all the way right" at or past the end, which seek()
// clamps and treats as live, instead of snapping it up to 2.5s short.
export function timelineMax(end) {
  return Math.ceil(end / SEEK_STEP) * SEEK_STEP;
}

// IVS uses this large finite duration for media whose length is not known yet.
export function recordingDuration(duration) {
  return Number.isFinite(duration) && duration > 0 && duration < 2 ** 30
    ? duration
    : null;
}

export function createRewindPlayer(core, source, reloadLive, onError) {
  const emitter = core.emitter.emitter;
  // Kick's Ended listeners, held back while the recording plays.
  const heldEnded = [];
  let rewound = false;
  let returningLive = false;
  // A seek target picked before the recording's real duration was known.
  let pendingTarget = null;
  let checksSinceSeek = 0;
  let lastPosition = null;
  let stalledChecks = 0;

  const goLive = () => {
    if (returningLive) return;
    returningLive = true;
    try {
      core.setPlaybackRate(1);
    } catch (error) {
      console.warn("[Kickstiny] Could not reset playback speed", error);
    }
    reloadLive();
  };
  const handleError = () => {
    onError("Recording unavailable.");
  };

  // Kick treats Ended as the channel going offline, so hold back every Ended
  // listener but ours, including any Kick adds after the recording loads.
  const holdEnded = () => {
    for (const listener of emitter.rawListeners("Ended")) {
      if (listener === goLive) continue;
      emitter.removeListener("Ended", listener);
      if (!heldEnded.includes(listener)) heldEnded.push(listener);
    }
  };

  const seekTo = (target) => {
    core.seekTo(target);
    checksSinceSeek = 0;
    lastPosition = null;
    stalledChecks = 0;
  };

  return {
    get rewound() {
      return rewound;
    },
    goLive,
    setPlaybackRate(rate) {
      if (rewound && !returningLive) core.setPlaybackRate(rate);
    },
    // Runs about once a second. `fallbackEnd` is the timeline's estimated end,
    // used while the recording's duration is unknown.
    checkCatchUp(fallbackEnd) {
      if (!rewound || returningLive) return;
      holdEnded();
      checksSinceSeek++;
      if (core.isSeeking() || core.isPaused()) {
        lastPosition = null;
        stalledChecks = 0;
        return;
      }

      const duration = recordingDuration(core.getDuration());
      if (pendingTarget !== null && duration !== null) {
        const target = pendingTarget;
        pendingTarget = null;
        // The estimated end ran past the recording, so the seek landed at its
        // end, where it would count as caught up. Step back from the end.
        if (target >= duration - LIVE_EDGE) {
          seekTo(Math.max(0, duration - SEEK_STEP));
          core.play();
          return;
        }
      }

      const last = duration ?? fallbackEnd;
      const position = core.getPosition();
      const state = core.getState();
      if (state === "Playing" && position >= last - LIVE_EDGE) {
        goLive();
        return;
      }

      const frozen =
        (state === "Buffering" || state === "Playing") &&
        lastPosition !== null &&
        Math.abs(position - lastPosition) < 0.1;
      lastPosition = position;
      stalledChecks =
        frozen && checksSinceSeek > SEEK_GRACE ? stalledChecks + 1 : 0;
      if (stalledChecks >= STALL_CHECKS && position >= last - STALL_WINDOW)
        goLive();
    },
    // `end` is the end of the timeline the viewer sees. Returns whether
    // playback moved to a point in the recording.
    seek(seconds, end) {
      const wasPaused = core.isPaused();
      const duration = rewound ? recordingDuration(core.getDuration()) : null;
      const last = duration ?? end;
      const target = Math.max(0, Math.min(seconds, last));
      if (!Number.isFinite(target)) return false;

      // Seeking to the very end can restart the recording (seen on iOS), and
      // dragging all the way right means "go to live" anyway. The recording
      // may have grown since the timeline was drawn, so its end counts too.
      if (target >= last - LIVE_EDGE || seconds >= end - LIVE_EDGE) {
        if (rewound) goLive();
        return false;
      }

      onError(null);
      if (!rewound) {
        holdEnded();
        emitter.on("Ended", goLive);
        core.addEventListener("PlayerError", handleError);
        rewound = true;
        core.load(source);
      }
      pendingTarget = duration === null ? target : null;
      seekTo(target);
      if (!wasPaused) core.play();
      return true;
    },
    dispose() {
      if (!rewound) return;
      emitter.removeListener("Ended", goLive);
      core.removeEventListener("PlayerError", handleError);
      const current = emitter.rawListeners("Ended");
      heldEnded.forEach((listener) => {
        if (!current.includes(listener)) emitter.on("Ended", listener);
      });
    },
  };
}
