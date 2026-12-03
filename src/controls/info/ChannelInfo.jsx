import React from "react";
import { Users, Clock } from "lucide-react";
import NumberFlow from "@number-flow/react";
import * as Tooltip from "@radix-ui/react-tooltip";
import ControlsTooltip from "../ControlsTooltip.jsx";

export default function ChannelInfo({
  username,
  viewerCount,
  time,
  rewound,
  onGoLive,
}) {
  return (
    <span className="channel-info">
      {username && (
        <span className="channel-info__username">
          <span className="channel-info__live-dot" />
          <span className="channel-info__username-text">{username}</span>
        </span>
      )}
      {viewerCount != null && (
        <span className="channel-info__meta">
          <Users size={12} strokeWidth={3} />
          <NumberFlow value={viewerCount} />
        </span>
      )}
      {time != null &&
        (rewound ? (
          // While rewound the clock shows the playback position, and clicking
          // it returns to live.
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                className="channel-info__meta channel-info__time--rewound"
                aria-label={`${time}: Go to live`}
                onClick={onGoLive}
                onKeyDown={(event) => {
                  if (event.key === " " || event.key === "Enter")
                    event.stopPropagation();
                }}
              >
                <Clock size={12} strokeWidth={3} />
                {time}
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <ControlsTooltip sideOffset={4}>Go to live</ControlsTooltip>
            </Tooltip.Portal>
          </Tooltip.Root>
        ) : (
          <span className="channel-info__meta">
            <Clock size={12} strokeWidth={3} />
            {time}
          </span>
        ))}
    </span>
  );
}
