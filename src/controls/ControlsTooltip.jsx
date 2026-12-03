import React from "react";
import TooltipContent from "../components/TooltipContent.jsx";
import TooltipArrow from "../components/TooltipArrow.jsx";

// The default offset tucks the tooltip into a padded button's edge, against
// its icon. A trigger without padding needs a positive offset instead.
export default function ControlsTooltip({ ref, sideOffset = -4, children }) {
  return (
    <TooltipContent ref={ref} side="top" sideOffset={sideOffset}>
      {children}
      <TooltipArrow />
    </TooltipContent>
  );
}
