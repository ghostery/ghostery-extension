/**
 * Ghostery Browser Extension
 * https://www.ghostery.com/
 *
 * Copyright 2017-present Ghostery GmbH. All rights reserved.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0
 */

// Uses SponsorBlock data from https://sponsor.ajay.app/
// API docs: https://wiki.sponsor.ajay.app/w/API_Docs
const API_URL = 'https://sponsor.ajay.app/api/skipSegments/';

async function sha256(text) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Returns the sponsor segments to skip in a YouTube video as `{ start, end, duration }`
// objects, where `duration` is the duration of the video when the segment was submitted
// (0 if unknown). The API is queried with a short prefix of the video ID hash,
// so it returns segments of many videos without learning which one is being watched.
export async function fetchSponsorSegments(videoId) {
  const hashPrefix = (await sha256(videoId)).slice(0, 5);
  const res = await fetch(`${API_URL}${hashPrefix}?category=sponsor`);

  // The API responds with 404 when there are no segments for the prefix
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Failed to fetch sponsor segments: ${res.status}`);

  const video = (await res.json()).find((v) => v.videoID === videoId);

  return (video?.segments || [])
    .filter((s) => s.actionType === 'skip')
    .map(({ segment: [start, end], videoDuration }) => ({ start, end, duration: videoDuration }));
}
