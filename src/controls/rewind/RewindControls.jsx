import React, { useRef, useState } from "react";
import * as Slider from "@radix-ui/react-slider";
import clsx from "clsx";
import Button from "../../components/Button.jsx";
import { formatTimestamp as timestamp } from "../../utils/format.js";
import { SEEK_STEP, timelineMax } from "./player.js";

// How close the bubble arrow's center may come to the bubble's edge: half the
// arrow's 10px width plus the 6px corner radius, as Tooltip.scss draws them.
const ARROW_INSET = 11;

// Only the primary button drags. A right-click, or Ctrl+click on a Mac, opens
// the context menu, which can swallow the release.
const isDragPress = (event) => event.button === 0 && !event.ctrlKey;

// Keys that step the thumb, as Radix maps them for a left-to-right slider.
const STEP_KEYS = {
  ArrowLeft: -1,
  ArrowDown: -1,
  PageDown: -10,
  ArrowRight: 1,
  ArrowUp: 1,
  PageUp: 10,
};

export default function RewindControls({
  timeline,
  error,
  seek,
  seekBy,
  goLive,
}) {
  const [preview, setPreview] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState(null);
  const thumbRef = useRef(null);
  const hoverRef = useRef(null);
  // Whether the current press moved the thumb, so a press that didn't can't
  // seek to wherever playback has advanced since it began.
  const movedRef = useRef(false);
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
    // Keep the bubble over the slider at either end, with its arrow still
    // under the pointer. The arrow has to stay clear of the bubble's rounded
    // corners, so near an end the bubble overhangs the slider by that much,
    // which the controls' padding leaves room for.
    const pointer = ratio * rect.width;
    const half = (hoverRef.current?.offsetWidth ?? 0) / 2 - ARROW_INSET;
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

  const endPress = (event) => {
    setDragging(false);
    setPreview(null);
    releaseTouchFocus(event);
  };

  // Radix snaps keyboard steps to the grid, so a step from a playback position
  // between grid points could move anywhere from half a step to one and a
  // half. Step exactly from the current position instead.
  const stepWithKeys = (event) => {
    const steps = STEP_KEYS[event.key];
    if (!steps) return;
    event.preventDefault();
    // As in Radix, Shift turns an arrow step into ten.
    const multiplier = event.shiftKey && !event.key.startsWith("Page") ? 10 : 1;
    seekBy(steps * multiplier * SEEK_STEP);
  };

  // The slider max is rounded up past the end, so clamp what it reports.
  const position = Math.min(
    dragging ? (preview ?? timeline.position) : timeline.position,
    timeline.end,
  );
  // While live, pin the thumb to the far right. The end grows every second
  // but the max only moves in whole steps, so end / max would creep and jump.
  const pinnedLive = !timeline.rewound && !(dragging && preview !== null);
  const sliderValue = pinnedLive ? max : position;
  return (
    <div className="rewind-controls">
      {error ? (
        <>
          <span className="rewind-controls__error" role="status">
            {error}
          </span>
          {/* Narrow screens hide the clock, so offer the way back here too. */}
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
            value={[sliderValue]}
            onPointerDownCapture={(event) => {
              if (!isDragPress(event)) return;
              movedRef.current = false;
              setPreview(null);
              setDragging(true);
            }}
            // Cancelling here skips Radix's handler, so the press doesn't drag.
            onPointerDown={(event) => {
              if (!isDragPress(event)) event.preventDefault();
            }}
            onPointerUp={(event) => {
              setDragging(false);
              releaseTouchFocus(event);
            }}
            onValueChange={([value]) => {
              movedRef.current = true;
              setPreview(value);
            }}
            onValueCommit={([value]) => {
              // Radix commits whenever the value differs from the one at the
              // press, which playback alone changes during a press.
              if (!dragging || movedRef.current) seek(value);
              setDragging(false);
            }}
            onPointerCancel={(event) => {
              endPress(event);
              setHover(null);
            }}
            // Also ends a press whose release never arrived.
            onLostPointerCapture={endPress}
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
              onKeyDown={stepWithKeys}
            >
              {dragging && (
                <span className="rewind-controls__preview" aria-hidden="true">
                  {timestamp(position)}
                </span>
              )}
            </Slider.Thumb>
          </Slider.Root>
        </>
      )}
    </div>
  );
}
