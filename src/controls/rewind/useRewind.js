import { useEffect, useRef, useState } from "react";
import { fetchCurrentRecording } from "../../utils/api.js";
import { extractUsernameFromUrl, parseKickTime } from "../../utils/format.js";
import { createRewindPlayer, recordingDuration } from "./player.js";

const reloadLive = () => window.location.reload();

// How far the recording's end trails the time since the broadcast started.
// Measured at 0-13s across channels, rising between playlist updates; a seek
// past the real end still steps back from it (see checkCatchUp).
const RECORDING_LAG = 10;

const CORE_METHODS = [
  "addEventListener",
  "removeEventListener",
  "getDuration",
  "getPosition",
  "getState",
  "isPaused",
  "isSeeking",
  "load",
  "play",
  "seekTo",
  "setPlaybackRate",
];
const EMITTER_METHODS = ["rawListeners", "on", "removeListener"];

// If Kick changes its internal player API, leave normal playback untouched.
function supportsRewind(core) {
  const emitter = core.emitter?.emitter;
  return (
    CORE_METHODS.every((name) => typeof core[name] === "function") &&
    EMITTER_METHODS.every((name) => typeof emitter?.[name] === "function")
  );
}

export function useRewind(core, livestreamId) {
  const playerRef = useRef(null);
  const [timeline, setTimeline] = useState(null);
  const [error, setError] = useState(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  // A rewind stays on its broadcast until the viewer returns to live, which
  // reloads the embed. While live, a new or ended broadcast replaces it.
  const [broadcastId, setBroadcastId] = useState(livestreamId);
  if (livestreamId !== broadcastId && !timeline?.rewound && !error)
    setBroadcastId(livestreamId);

  useEffect(() => {
    const username = extractUsernameFromUrl(window.location.href);
    if (!username || !broadcastId || !supportsRewind(core)) return;

    const abort = new AbortController();
    let retry;
    let retryDelay = 60000;
    let progress;
    // Back off, up to 15 minutes, for channels whose recording never appears.
    const scheduleRetry = () => {
      retry = setTimeout(discover, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15 * 60000);
    };

    const discover = async () => {
      try {
        const recording = await fetchCurrentRecording(
          username,
          broadcastId,
          abort.signal,
        );
        if (abort.signal.aborted) return;
        if (!recording) {
          scheduleRetry();
          return;
        }

        const startedAt = parseKickTime(recording.start_time);
        if (!Number.isFinite(startedAt)) {
          console.warn(
            "[Kickstiny] Recording start time not understood",
            recording.start_time,
          );
          scheduleRetry();
          return;
        }
        const player = createRewindPlayer(
          core,
          recording.source,
          reloadLive,
          setError,
        );
        playerRef.current = player;
        const update = () => {
          const available = Math.max(
            0,
            (Date.now() - startedAt) / 1000 - RECORDING_LAG,
          );
          player.checkCatchUp(available);
          const duration = player.rewound
            ? recordingDuration(core.getDuration())
            : null;
          const end = duration ?? available;
          const position = player.rewound
            ? Math.min(core.getPosition(), end)
            : end;
          setTimeline({ end, position, rewound: player.rewound });
        };
        update();
        progress = setInterval(update, 1000);
      } catch (error) {
        if (!abort.signal.aborted) {
          console.warn("[Kickstiny] Recording not available", error);
          scheduleRetry();
        }
      }
    };

    discover();
    return () => {
      abort.abort();
      clearTimeout(retry);
      clearInterval(progress);
      playerRef.current?.dispose();
      playerRef.current = null;
      setTimeline(null);
      setError(null);
    };
  }, [core, broadcastId]);

  const seek = (seconds) => {
    if (!timeline) return;
    try {
      if (playerRef.current?.seek(seconds, timeline.end))
        setTimeline({
          ...timeline,
          position: Math.max(0, Math.min(seconds, timeline.end)),
          rewound: true,
        });
    } catch (error) {
      console.warn("[Kickstiny] Could not seek the recording", error);
      setError("Recording unavailable.");
    }
  };
  const seekBy = (delta) => {
    if (timeline) seek(timeline.position + delta);
  };

  const goLive = () => playerRef.current?.goLive();
  const changePlaybackRate = (rate) => {
    playerRef.current?.setPlaybackRate(rate);
    setPlaybackRate(rate);
  };

  return {
    timeline,
    error,
    seek,
    seekBy,
    goLive,
    playbackRate,
    changePlaybackRate,
  };
}
