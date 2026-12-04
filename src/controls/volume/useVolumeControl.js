import { useState, useCallback, useEffect, useRef } from "react";
import { usePreferences } from "../usePreferences.js";

function clampVolume(volume) {
  return Math.max(0, Math.min(100, volume));
}

function normalizeVolume(volume) {
  return clampVolume(volume) / 100;
}

function getUrlMuted() {
  try {
    return new URLSearchParams(window.location.search).get("muted") === "true";
  } catch {
    return false;
  }
}

// The player reports volume as a 32-bit float, so 0.2 comes back as 0.2000000029.
const VOLUME_TOLERANCE = 0.001;

export function useVolumeControl(core) {
  const { savedVolume, setSavedVolume } = usePreferences();
  const urlMuted = getUrlMuted();
  const [volume, setVolume] = useState(savedVolume);
  const [isMuted, setIsMuted] = useState(urlMuted);
  const hasAppliedInitialVolume = useRef(false);
  // What the player should be set to. Kick resets the player to 60% and
  // unmutes it when the page narrows to 768px or less (e.g. when the window
  // moves to a monitor with different scaling), so the player is put back to
  // these values whenever it reports something else.
  const targetVolume = useRef(clampVolume(savedVolume));
  const targetMuted = useRef(urlMuted);

  const handleVolumeChange = useCallback(
    (newVolume) => {
      const clampedVolume = clampVolume(newVolume);
      if (clampedVolume === volume) return;
      targetVolume.current = clampedVolume;
      targetMuted.current = clampedVolume === 0;
      setVolume(clampedVolume);
      setSavedVolume(clampedVolume);
      core.setVolume(normalizeVolume(clampedVolume));
      core.setMuted(clampedVolume === 0);
      setIsMuted(clampedVolume === 0);
    },
    [core, volume, setSavedVolume],
  );

  const handleVolumeScroll = useCallback(
    (event) => {
      event.preventDefault();

      if (event.deltaY === 0) return;

      // Step 1 unit if trackpad, 5 units if mouse wheel
      const isLikelyTrackpad =
        !Number.isInteger(event.deltaY) ||
        (event.deltaMode === 0 && Math.abs(event.deltaY) < 10);
      const stepSize = isLikelyTrackpad ? 1 : 5;
      const direction = Math.sign(-event.deltaY);

      handleVolumeChange(volume + direction * stepSize);
    },
    [volume, handleVolumeChange],
  );

  const handleMuteToggle = useCallback(() => {
    targetMuted.current = !isMuted;
    setVolume(isMuted ? savedVolume : 0);
    setIsMuted(!isMuted);
    core.setMuted(!isMuted);
  }, [core, isMuted, savedVolume]);

  useEffect(() => {
    const handler = (event) => {
      // Restore the saved volume on Ready, after Kick sets its default.
      // The slider may already show the saved value, so update the player here.
      if (
        !hasAppliedInitialVolume.current &&
        event.data?.arg?.key === "state" &&
        event.data?.arg?.value === "Ready"
      ) {
        console.debug("[Kickstiny] Re-applying saved volume");
        hasAppliedInitialVolume.current = true;
        const initialVolume = clampVolume(savedVolume);
        // Embed hosts can request muted startup with ?muted=true.
        const initialMuted = urlMuted || initialVolume === 0;
        targetVolume.current = initialVolume;
        targetMuted.current = initialMuted;
        core.setVolume(normalizeVolume(initialVolume));
        core.setMuted(initialMuted);
        setVolume(initialVolume);
        setIsMuted(initialMuted);
      }

      if (
        hasAppliedInitialVolume.current &&
        event.data?.arg?.key === "volume" &&
        Math.abs(event.data.arg.value - normalizeVolume(targetVolume.current)) >
          VOLUME_TOLERANCE
      ) {
        console.debug("[Kickstiny] Restoring volume changed by the player");
        core.setVolume(normalizeVolume(targetVolume.current));
      }

      if (event.data?.arg?.key === "muted") {
        // The message can be an echo of an earlier change, so prefer the
        // player's current state when it is available.
        const newMuted =
          typeof core.isMuted === "function"
            ? core.isMuted()
            : event.data.arg.value;
        if (
          hasAppliedInitialVolume.current &&
          !newMuted &&
          targetMuted.current
        ) {
          // Only Kickstiny unmutes on purpose; undo Kick's unmute.
          console.debug("[Kickstiny] Restoring mute changed by the player");
          core.setMuted(true);
          return;
        }
        // The browser can mute the player itself, e.g. when autoplay is blocked.
        targetMuted.current = newMuted;
        if (newMuted !== isMuted) {
          setIsMuted(newMuted);
          setVolume(newMuted ? 0 : savedVolume);
        }
      }
    };

    core.worker.addEventListener("message", handler);
    return () => {
      core.worker.removeEventListener("message", handler);
    };
  }, [core, savedVolume, isMuted, urlMuted]);

  return {
    volume,
    isMuted,
    handleVolumeChange,
    handleVolumeScroll,
    handleMuteToggle,
  };
}
