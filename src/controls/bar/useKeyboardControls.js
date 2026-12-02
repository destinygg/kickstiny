import { useEffect } from "react";
import { SEEK_STEP } from "../rewind/player.js";

export function useKeyboardControls({
  onPlayPause,
  onMuteToggle,
  onFullscreenToggle,
  onSeekBy,
  barRef,
  container,
  showControls,
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      const target = event.target;
      // The settings menu renders into the bar once it exists; check for it
      // directly too in case it opened before then.
      const inMenu = Boolean(target.closest?.("[data-radix-menu-content]"));
      const inControls = inMenu || Boolean(barRef.current?.contains(target));

      // A key one of our sliders or menus handled is activity in the bar, not
      // a shortcut. A key another script on the page cancelled still counts.
      if (event.defaultPrevented && inControls) {
        showControls();
        return;
      }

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
          // The settings menu doesn't handle left and right, but they still
          // mean navigating it, not seeking.
          if (
            !onSeekBy ||
            inMenu ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
          )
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
    barRef,
    container,
    onPlayPause,
    onMuteToggle,
    onFullscreenToggle,
    onSeekBy,
    showControls,
  ]);
}
