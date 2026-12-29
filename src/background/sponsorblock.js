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

import { store } from 'hybrids';

import Options, { getPausedDetails } from '/store/options.js';
import Youtube from '/store/youtube.js';
import { SPONSORBLOCK_URL } from '/utils/urls.js';

export async function getSponsorSegments(videoId, hostname) {
  if (hostname !== 'www.youtube.com' && hostname !== 'm.youtube.com') return [];
  if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return [];

  const { sponsorBlock } = await store.resolve(Youtube);
  if (!sponsorBlock || getPausedDetails(await store.resolve(Options), hostname)) return [];

  // Request a bucket of videos, then match the full ID locally so SponsorBlock
  // only receives a five-character hash prefix. https://wiki.sponsor.ajay.app/w/API_Docs
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(videoId));
  const prefix = Array.from(new Uint8Array(hash, 0, 3), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 5);
  const response = await fetch(`${SPONSORBLOCK_URL}/api/skipSegments/${prefix}?category=sponsor`, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`SponsorBlock returned ${response.status}`);

  const videos = await response.json();
  const video = videos.find((entry) => entry.videoID === videoId);
  if (!video) return [];

  const segments = [];
  for (const { actionType, category, segment, videoDuration = 0 } of video.segments) {
    if (actionType !== 'skip' || (category && category !== 'sponsor')) continue;
    if (!Array.isArray(segment)) continue;
    const [start, end] = segment;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) continue;
    segments.push({ start, end, duration: videoDuration });
  }
  return segments;
}
