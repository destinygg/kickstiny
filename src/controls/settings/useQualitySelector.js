import { useState, useEffect, useCallback } from "react";
import { usePreferences } from "../usePreferences.js";

const AUTO_QUALITY = { label: "Auto", value: "auto" };
const BEST_QUALITY = { label: "Best", value: "best" };

// Highest bitrate first, so "best" can take the first entry
function sortQualities(qualities) {
  return [...qualities].sort((a, b) => b.bitrate - a.bitrate);
}

// The player only announces its qualities once, so read them directly in case
// that message went out before the controls mounted
function readQualities(core) {
  try {
    const qualities = core.getQualities?.();
    return qualities?.length ? sortQualities(qualities) : [];
  } catch {
    return [];
  }
}

export function useQualitySelector(core) {
  const { savedQuality, setSavedQuality } = usePreferences();
  const [selectedQuality, setSelectedQuality] = useState(AUTO_QUALITY);
  const [qualities, setQualities] = useState(() => readQualities(core));

  const handleQualityChange = useCallback(
    (value) => {
      if (!value) {
        return;
      }

      if (value === "auto") {
        setSelectedQuality(AUTO_QUALITY);
        core.setAutoQualityMode(true);
        setSavedQuality("auto");
        return;
      }

      if (value === "best") {
        // "best" is a fake option, resolves to the highest bitrate
        const bestQuality = qualities[0];
        if (bestQuality) {
          setSelectedQuality({
            value: "best",
            label: `${BEST_QUALITY.label} (${bestQuality.name})`,
          });
          core.setAutoQualityMode(false);
          core.setQuality(bestQuality);
        } else {
          // fallback to auto, keep saved selection as "best"
          console.warn("[KickQuality] best quality could not be resolved");
          setSelectedQuality(AUTO_QUALITY);
          core.setAutoQualityMode(true);
        }
        setSavedQuality("best");
        return;
      }

      setSelectedQuality({ label: value, value: value });

      const targetQuality = qualities.find((quality) => quality.name === value);
      if (!targetQuality) {
        console.warn("[KickQuality] quality option missing", value);
        return;
      }

      core.setAutoQualityMode(false);
      core.setQuality(targetQuality);

      setSavedQuality(value);
    },
    [core, qualities, setSavedQuality],
  );

  useEffect(() => {
    const handler = (event) => {
      const { type, arg } = event.data;

      if (arg?.key === "qualities") {
        if (arg.value?.length) {
          setQualities(sortQualities(arg.value));
        }
        return;
      }

      if (!savedQuality) {
        return;
      }

      if (type === 12 && arg?.key === "autoQualityMode") {
        const shouldBeAuto = savedQuality === "auto";
        if (arg.value !== shouldBeAuto) {
          console.debug(
            `[Kickstiny] Enforcing auto quality mode ${shouldBeAuto} (player changed to ${arg.value})`,
          );
          handleQualityChange(savedQuality);
        }
      }
    };

    core.worker.addEventListener("message", handler);

    // Catch qualities announced between the first render and subscribing
    setQualities((current) => {
      if (current.length) return current;
      const fresh = readQualities(core);
      return fresh.length ? fresh : current;
    });

    return () => {
      core.worker.removeEventListener("message", handler);
    };
  }, [core, savedQuality, handleQualityChange]);

  useEffect(() => {
    if (!savedQuality || !qualities.length) {
      return;
    }

    if (["auto", "best"].includes(savedQuality)) {
      handleQualityChange(savedQuality);
      return;
    }

    if (qualities.some((quality) => quality.name === savedQuality)) {
      handleQualityChange(savedQuality);
    }
  }, [qualities, savedQuality, handleQualityChange]);

  const qualityOptions = [
    AUTO_QUALITY,
    BEST_QUALITY,
    ...qualities.map((q) => ({ value: q.name, label: q.name })),
  ];

  return {
    selectedQuality,
    qualityOptions,
    handleQualityChange,
  };
}
