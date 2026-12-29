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

import { createOverlay } from './overlay.js';

const SEEK_TOLERANCE = 0.01; // seconds
const DURATION_TOLERANCE = 2; // seconds

// Desktop Shorts have their own player. Mobile Shorts use the main player.
// Other players (including hover previews) don't play the video in the URL.
function playerSelector() {
  return location.pathname.startsWith('/shorts/') && location.hostname === 'www.youtube.com'
    ? '#shorts-player'
    : '#movie_player';
}

function getVideoId(player) {
  if (location.pathname === '/watch') return new URLSearchParams(location.search).get('v');

  const match = location.pathname.match(/^\/(?:shorts|live)\/([^/]+)/);
  if (match) return match[1];

  // YouTube keeps the watch page in the document when the player is minimized.
  if (player.closest('ytd-miniplayer')) {
    return document.querySelector('ytd-watch-flexy')?.getAttribute('video-id');
  }
}

// Browsers can round seeks down. Both skipping to the end and undoing to
// the start must land on the intended side of the boundary.
function contains({ start, end }, time) {
  return start - SEEK_TOLERANCE <= time && time < end - SEEK_TOLERANCE;
}

function update(session, player, seeking) {
  const { video, segments } = session;
  // A new player needs its own controls, but the same video keeps its seek history.
  if (segments && session.player !== player) {
    session.overlay?.remove();
    session.player = player;
    session.overlay = createOverlay(player);
  }

  // Ads reuse the same video element with their own duration and seeks.
  if (video.closest('.ad-showing')) return;

  const { currentTime, duration } = video;
  if (seeking) {
    // A manual seek (including Undo) opts out of the segment it lands in.
    if (
      session.skipTarget === null ||
      Math.abs(currentTime - session.skipTarget) > SEEK_TOLERANCE
    ) {
      session.seekTime = currentTime;
    }
    session.skipTarget = null;
    return;
  }
  if (!segments?.length) return;

  // The URL and player can change out of step. Ignore segments recorded
  // for a different cut of the video; zero means the duration is unknown.
  if (duration !== session.duration) {
    session.duration = duration;
    session.matches = segments.filter(
      (s) => !s.duration || Math.abs(s.duration - duration) < DURATION_TOLERANCE,
    );
  }
  session.overlay.mark(session.matches, duration);

  // currentTime changes before the browser dispatches the seeking event.
  if (video.paused || video.seeking) return;
  const segment = session.matches.find(
    (s) => contains(s, currentTime) && !contains(s, session.seekTime),
  );
  if (!segment) return;

  session.skipTarget = segment.end;
  video.currentTime = segment.end;
  session.overlay.notify(() => {
    session.seekTime = segment.start;
    video.currentTime = segment.start;
  });
}

export function setupSponsorBlock(navigateEvent) {
  // A Firefox extension update invalidates the old script but leaves its DOM behind.
  for (const node of document.querySelectorAll(
    'ghostery-sponsorblock, ghostery-sponsorblock-markers, ghostery-sponsorblock-label',
  )) {
    node.remove();
  }

  let enabled;
  let current;

  function reset() {
    current?.overlay?.remove();
    current = null;
  }

  async function load(session) {
    const { video, videoId } = session;
    let segments;
    try {
      segments = await chrome.runtime.sendMessage({
        action: 'youtube:sponsor-segments',
        videoId,
      });
    } catch {
      // The extension context may have been invalidated by an update.
      return;
    }

    // The same ID can be reopened or disabled while a request is pending.
    if (current !== session || !segments?.length) return;
    const player = video.closest(playerSelector());
    if (!video.isConnected || !player || getVideoId(player) !== videoId) return reset();

    session.segments = segments;
    update(session, player); // Paused videos may not get another timeupdate.
  }

  function track(video, seeking = false) {
    if (!enabled || !(video instanceof HTMLVideoElement)) return;
    const player = video.closest(playerSelector());
    if (!player) return;
    const videoId = getVideoId(player);
    if (!videoId || !/^[\w-]{11}$/.test(videoId)) return reset();

    if (current?.video !== video || current.videoId !== videoId) {
      reset();
      current = { video, videoId, seekTime: NaN, skipTarget: null };
      load(current);
    }
    update(current, player, seeking);
  }

  function refresh() {
    if (!enabled) return;
    const video = document.querySelector(`${playerSelector()} video`);
    if (video) track(video);
    else reset();
  }

  // Capture non-bubbling media events, including those of replacement players.
  for (const type of ['durationchange', 'timeupdate', 'seeking']) {
    document.addEventListener(type, (event) => track(event.target, type === 'seeking'), true);
  }
  window.addEventListener(navigateEvent, refresh, true);

  chrome.storage.local.onChanged.addListener(({ youtube, options }) => {
    if (youtube && Boolean(youtube.newValue?.sponsorBlock) !== enabled) {
      enabled = Boolean(youtube.newValue?.sponsorBlock);
      reset();
      refresh();
    } else if (
      current &&
      options &&
      ['mode', 'paused', 'zapped'].some(
        (key) =>
          JSON.stringify(options.oldValue?.[key]) !== JSON.stringify(options.newValue?.[key]),
      )
    ) {
      // Recheck protection in the background on the next media event.
      reset();
    }
  });
  chrome.storage.local.get('youtube').then(({ youtube }) => {
    enabled ??= Boolean(youtube?.sponsorBlock);
    refresh();
  });
}
