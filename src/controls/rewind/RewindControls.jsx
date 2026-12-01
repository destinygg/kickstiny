import React, { useRef, useState } from "react";
import * as Slider from "@radix-ui/react-slider";
import clsx from "clsx";
import Button from "../../components/Button.jsx";
import { SEEK_STEP, timelineMax } from "./player.js";

function timestamp(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, "0");
  return `${hours}:${minutes}:${String(total % 60).padStart(2, "0")}`;
}

export default function RewindControls({ timeline, error, seek, goLive }) {
  const [preview, setPreview] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState(null);
  const thumbRef = useRef(null);
  const hoverRef = useRef(null);
  if (!timeline || timeline.end <= 0) return null;

  const max = timelineMax(timeline.end);

  // Show the time under a mouse pointer, snapped the way the slider snaps a
  // click, so clicking lands on the time shown.
  const trackHover = (event) => {
    if (event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / rect.width),
    );
    const time = Math.min(
      Math.round((ratio * max) / SEEK_STEP) * SEEK_STEP,
      timeline.end,
    );
    // Keep the bubble inside the slider at either end, with its arrow still
    // under the pointer.
    const pointer = ratio * rect.width;
    const half = (hoverRef.current?.offsetWidth ?? 0) / 2;
    const x = Math.min(
      Math.max(pointer, half),
      Math.max(half, rect.width - half),
    );
    setHover({ time, x, arrow: pointer - x });
  };

  // The slider focuses its thumb on press. After a touch, drop that focus so
  // it can't keep a hidden bar on screen; mice keep it for arrow keys.
  const releaseTouchFocus = (event) => {
    if (event.pointerType !== "mouse") thumbRef.current?.blur();
  };

  // The slider max is rounded up past the end, so clamp what it reports.
  const position = Math.min(
    dragging ? (preview ?? timeline.position) : timeline.position,
    timeline.end,
  );
  return (
    <div className="rewind-controls">
      {error ? (
        <>
          <span className="rewind-controls__error" role="status">
            {error}
          </span>
          {/* Phones hide the channel name, so offer the way back here too. */}
          <Button
            variant="secondary"
            size="small"
            onClick={goLive}
            onKeyDown={(event) => {
              if (event.key === " " || event.key === "Enter")
                event.stopPropagation();
            }}
          >
            <span className="rewind-controls__live-dot" />
            Go to live
          </Button>
        </>
      ) : (
        <>
          <Slider.Root
            className={clsx(
              "slider rewind-controls__slider",
              dragging && "rewind-controls__slider--dragging",
            )}
            min={0}
            max={max}
            step={SEEK_STEP}
            value={[position]}
            onPointerDownCapture={() => {
              setPreview(null);
              setDragging(true);
            }}
            onPointerUp={(event) => {
              setDragging(false);
              releaseTouchFocus(event);
            }}
            onValueChange={([value]) => setPreview(value)}
            onValueCommit={([value]) => {
              seek(value);
              setDragging(false);
            }}
            onPointerCancel={(event) => {
              setDragging(false);
              setPreview(null);
              setHover(null);
              releaseTouchFocus(event);
            }}
            onPointerMove={trackHover}
            onPointerLeave={() => setHover(null)}
          >
            {hover && (
              <span
                ref={hoverRef}
                className="rewind-controls__hover"
                style={{
                  left: `${hover.x}px`,
                  "--arrow-offset": `${hover.arrow}px`,
                }}
                aria-hidden="true"
              >
                {timestamp(hover.time)}
              </span>
            )}
            <Slider.Track className="slider__track">
              <Slider.Range className="slider__range" />
            </Slider.Track>
            <Slider.Thumb
              ref={thumbRef}
              className="slider__thumb"
              aria-label="Rewind current broadcast"
              aria-valuetext={`${timestamp(position)} of ${timestamp(timeline.end)}`}
            >
              {dragging && (
                <span className="rewind-controls__preview" aria-hidden="true">
                  {timestamp(position)}
                </span>
              )}
            </Slider.Thumb>
          </Slider.Root>
          <span className="rewind-controls__time">{timestamp(position)}</span>
        </>
      )}
    </div>
  );
}
