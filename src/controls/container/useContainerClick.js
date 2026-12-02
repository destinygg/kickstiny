import { useCallback, useRef } from "react";

// Clicks on the video toggle playback, except a click that closes the settings
// menu. The menu closes on pointerdown, before the click arrives, so whether it
// was open has to be noted on the way down.
export function useContainerClick({
  barRef,
  clickToPlayPause,
  onPlayPause,
  showControls,
}) {
  const isMenuOpenRef = useRef(false);
  const closesMenuRef = useRef(false);

  const setMenuOpen = useCallback((open) => {
    isMenuOpenRef.current = open;
  }, []);

  const onPointerDownCapture = useCallback(
    (e) => {
      closesMenuRef.current =
        isMenuOpenRef.current && !barRef.current?.contains(e.target);
    },
    [barRef],
  );

  const onClick = useCallback(
    (e) => {
      if (barRef.current?.contains(e.target)) return;
      const closesMenu = closesMenuRef.current;
      closesMenuRef.current = false;
      if (clickToPlayPause && !closesMenu) {
        onPlayPause();
      }
      showControls();
    },
    [barRef, clickToPlayPause, onPlayPause, showControls],
  );

  return { onPointerDownCapture, onClick, setMenuOpen };
}
