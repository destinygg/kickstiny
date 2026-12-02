export async function fetchChannelInfo(username, signal) {
  const response = await fetch(
    `https://kick.com/api/v2/channels/${username}/info`,
    { signal, cache: "no-store" },
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch channel info: ${response.status}`);
  }

  return await response.json();
}

export async function fetchViewerCount(livestreamId, signal) {
  const response = await fetch(
    `https://kick.com/current-viewers?ids[]=${livestreamId}`,
    { signal },
  );

  if (!response.ok) {
    throw new Error(`Failed to fetch viewer count: ${response.status}`);
  }

  const data = await response.json();

  if (Array.isArray(data) && data.length > 0 && data[0].viewers !== undefined) {
    return data[0].viewers;
  }

  return null;
}

// Kick's video lists no longer include recording URLs, so ask its playback API,
// which returns the current broadcast's recording as its "dvr" stream.
export async function fetchCurrentRecording(username, livestreamId, signal) {
  const { livestream } = await fetchChannelInfo(username, signal);
  // The playback API identifies broadcasts by their vod_id.
  if (livestream?.id !== livestreamId || !livestream.vod_id) return null;

  const response = await fetch(
    `https://web.kick.com/api/v1/stream/${livestream.vod_id}/playback`,
    {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      // Kick's player describes itself here, but only these objects are
      // required.
      body: JSON.stringify({
        video_player: { player: {} },
        video_session: {},
        user_session: {},
      }),
    },
  );
  if (!response.ok)
    throw new Error(`Recording request failed: ${response.status}`);

  const source = (await response.json()).playback_url?.dvr;
  return source ? { source, start_time: livestream.start_time } : null;
}
