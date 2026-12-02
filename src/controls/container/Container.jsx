import React, { useRef } from "react";
import ControlsBar from "../bar/ControlsBar.jsx";
import { useControlsVisibility } from "./useControlsVisibility.js";
import { useContainerClick } from "./useContainerClick.js";
import { usePlaybackControl } from "../play/usePlaybackControl.js";
import { usePreferences } from "../usePreferences.js";
import { useVolumeControl } from "../volume/useVolumeControl.js";

export default function Container({ core, videoContainer, videoElement }) {
  const containerRef = useRef(null);
  const barRef = useRef(null);
  const { shouldShow, showControls } = useControlsVisibility(
    containerRef,
    barRef,
  );
  const { isPlaying, handlePlayPause } = usePlaybackControl(core);
  const { clickToPlayPause, setClickToPlayPause } = usePreferences();
  const {
    volume,
    isMuted,
    handleVolumeChange,
    handleVolumeScroll,
    handleMuteToggle,
  } = useVolumeControl(core);

  const { onPointerDownCapture, onClick, setMenuOpen } = useContainerClick({
    barRef,
    clickToPlayPause,
    onPlayPause: handlePlayPause,
    showControls,
  });

  return (
    <div
      ref={containerRef}
      className="kickstiny-container"
      onPointerDownCapture={onPointerDownCapture}
      onClick={onClick}
      onWheel={handleVolumeScroll}
    >
      <ControlsBar
        core={core}
        videoContainer={videoContainer}
        videoElement={videoElement}
        shouldShow={shouldShow}
        barRef={barRef}
        isPlaying={isPlaying}
        handlePlayPause={handlePlayPause}
        showControls={showControls}
        clickToPlayPause={clickToPlayPause}
        onClickToPlayChange={setClickToPlayPause}
        onSettingsOpenChange={setMenuOpen}
        volume={volume}
        isMuted={isMuted}
        handleVolumeChange={handleVolumeChange}
        handleVolumeScroll={handleVolumeScroll}
        handleMuteToggle={handleMuteToggle}
      />
    </div>
  );
}
