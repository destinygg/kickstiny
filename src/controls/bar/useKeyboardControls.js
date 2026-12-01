import { useEffect } from "react";
import { SEEK_STEP } from "../rewind/player.js";

export function useKeyboardControls({
  onPlayPause,
  onMuteToggle,
  onFullscreenToggle,
  onSeekBy,
  container,
  showControls,
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.defaultPrevented) return;

      // Prevent default behavior for these keys
      const key = event.key.toLowerCase();

      switch (key) {
        case " ": // Spacebar
          event.preventDefault();
          showControls();
          onPlayPause();
          break;
        case "m":
          event.preventDefault();
          showControls();
          onMuteToggle();
          break;
        case "f":
          event.preventDefault();
          showControls();
          onFullscreenToggle();
          break;
        case "arrowleft":
        case "arrowright":
          // Leave modified arrows (e.g. Alt+Left for history) to the browser.
          if (!onSeekBy || event.altKey || event.ctrlKey || event.metaKey)
            break;
          event.preventDefault();
          showControls();
          onSeekBy(key === "arrowleft" ? -SEEK_STEP : SEEK_STEP);
          break;
        default:
          break;
      }
    };

    // Listen on document so keyboard shortcuts work anywhere on the page
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    container,
    onPlayPause,
    onMuteToggle,
    onFullscreenToggle,
    onSeekBy,
    showControls,
  ]);
}
