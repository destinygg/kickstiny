// How close to the end of the recording counts as caught up with live.
const LIVE_EDGE = 2;

// Timeline step in seconds, for arrow keys and dragging. It must exceed
// 2 × LIVE_EDGE: dragging snaps to this grid, so one step back from live can
// land as little as half a step behind, which must still be outside LIVE_EDGE.
export const SEEK_STEP = 5;

// IVS treats a seek to exactly 0 in a growing recording as a seek to its live
// edge, so the start of the recording is sought just after 0.
export const RECORDING_START = 0.1;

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
      if (core.isSeeking() || core.isPaused()) return;

      const duration = recordingDuration(core.getDuration());
      if (pendingTarget !== null && duration !== null) {
        const target = pendingTarget;
        pendingTarget = null;
        // The estimated end ran past the recording, so the seek landed at its
        // end, where it would count as caught up. Step back from the end.
        if (target >= duration - LIVE_EDGE) {
          core.seekTo(Math.max(RECORDING_START, duration - SEEK_STEP));
          core.play();
          return;
        }
      }

      // Kick's recording reports its duration and grows as it refreshes, and
      // playback at a higher speed reaches its end while still Playing.
      const last = duration ?? fallbackEnd;
      if (
        core.getState() === "Playing" &&
        core.getPosition() >= last - LIVE_EDGE
      )
        goLive();
    },
    // `end` is the end of the timeline the viewer sees. Returns whether
    // playback moved to a point in the recording.
    seek(seconds, end) {
      const wasPaused = core.isPaused();
      const duration = rewound ? recordingDuration(core.getDuration()) : null;
      const last = duration ?? end;
      const target = Math.max(RECORDING_START, Math.min(seconds, last));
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
      core.seekTo(target);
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
