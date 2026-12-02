import { useState, useEffect } from "react";
import { fetchChannelInfo, fetchViewerCount } from "../../utils/api.js";
import { formatUptime, extractUsernameFromUrl } from "../../utils/format.js";

// While live, check the channel this often to notice the broadcast ending or
// restarting under a new id.
const LIVE_REFRESH = 5 * 60000;

export function useChannelInfo() {
  const [username, setUsername] = useState(null);
  const [viewerCount, setViewerCount] = useState(null);
  const [uptime, setUptime] = useState(null);
  const [startTime, setStartTime] = useState(null);
  const [livestreamId, setLivestreamId] = useState(null);

  useEffect(() => {
    const extractedUsername = extractUsernameFromUrl(window.location.href);
    if (!extractedUsername) {
      return;
    }

    const abort = new AbortController();
    let retry;
    let retryDelay = 60000;
    // Back off, up to 15 minutes, while the channel is offline or failing.
    const scheduleRetry = () => {
      retry = setTimeout(loadChannelInfo, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15 * 60000);
    };
    let currentLivestreamId = null;
    let viewerCountInterval;

    const updateViewerCount = async (livestreamId) => {
      try {
        const viewers = await fetchViewerCount(livestreamId, abort.signal);
        if (
          !abort.signal.aborted &&
          livestreamId === currentLivestreamId &&
          viewers !== null
        ) {
          setViewerCount(viewers);
        }
      } catch (error) {
        if (!abort.signal.aborted) {
          console.error("[Kickstiny] Error fetching viewer count", error);
        }
      }
    };

    const loadChannelInfo = async () => {
      try {
        const data = await fetchChannelInfo(extractedUsername, abort.signal);
        if (abort.signal.aborted) return;

        if (data.user?.username) {
          setUsername(data.user.username);
        }

        const livestream = data.livestream?.id ? data.livestream : null;
        const livestreamId = livestream?.id ?? null;
        if (livestreamId !== currentLivestreamId) {
          // The broadcast started, ended, or restarted.
          currentLivestreamId = livestreamId;
          clearInterval(viewerCountInterval);
          setLivestreamId(livestreamId);
          setViewerCount(livestream?.viewer_count ?? null);
          setStartTime(livestream?.start_time || null);
          if (livestreamId) {
            updateViewerCount(livestreamId);
            viewerCountInterval = setInterval(
              () => updateViewerCount(livestreamId),
              60000,
            );
          }
        }
        if (!livestreamId) {
          scheduleRetry();
          return;
        }

        retryDelay = 60000;
        retry = setTimeout(loadChannelInfo, LIVE_REFRESH);
      } catch (error) {
        if (!abort.signal.aborted) {
          console.error("[Kickstiny] Error fetching channel info", error);
          scheduleRetry();
        }
      }
    };

    loadChannelInfo();

    return () => {
      abort.abort();
      clearTimeout(retry);
      clearInterval(viewerCountInterval);
    };
  }, []);

  useEffect(() => {
    if (!startTime) {
      setUptime(null);
      return;
    }

    const updateUptime = () => setUptime(formatUptime(startTime));
    updateUptime();
    const uptimeInterval = setInterval(updateUptime, 1000);
    return () => clearInterval(uptimeInterval);
  }, [startTime]);

  return { username, viewerCount, uptime, livestreamId };
}
