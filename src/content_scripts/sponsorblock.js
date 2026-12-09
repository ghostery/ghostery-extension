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

const NOTIFICATION_TIMEOUT = 5000; // milliseconds

// A seek can land slightly before its target, as Chromium rounds the time down
// to microseconds. Both ends of a segment are moved earlier by this tolerance,
// so skipping lands after the segment, and undoing a skip lands inside it.
const SEEK_TOLERANCE = 0.01; // seconds

// Segments are submitted with the duration of their video, which has to match
// the playing one, as YouTube can switch the video before or after the URL
// changes, and as segments are outdated when a video is edited later.
const DURATION_TOLERANCE = 2; // seconds

// Firefox stops this script when the extension updates. What the old
// script rendered stays in the page, so the new script removes it.
for (const element of document.querySelectorAll(
  'ghostery-sponsorblock, ghostery-sponsorblock-markers, ghostery-sponsorblock-label',
)) {
  element.remove();
}

let videoId = null;
let segments = [];
let notification = null;
let markers = null;
let markersDuration = NaN;

// Labels a hovered segment in the time pill of the YouTube tooltip,
// next to the time, like YouTube shows the title of a chapter
const label = document.createElement('ghostery-sponsorblock-label');
label.textContent = chrome.i18n.getMessage('sponsorblock_segment');

// The position the user last seeked to (NaN if none). The segment containing
// it is not skipped, as the user chose to watch it, e.g. with the undo button.
let seekTime = NaN;

// The seek skipping a segment is not done by the user
let skipping = false;

function contains(segment, time) {
  return time >= segment.start - SEEK_TOLERANCE && time < segment.end - SEEK_TOLERANCE;
}

function getVideoSegments(video) {
  return segments.filter(
    ({ duration }) => !duration || Math.abs(duration - video.duration) < DURATION_TOLERANCE,
  );
}

function getVideoId(video) {
  const { pathname, search } = location;
  const id =
    pathname === '/watch'
      ? new URLSearchParams(search).get('v')
      : pathname.match(/^\/(?:shorts|live)\/([^/]+)/)?.[1] ||
        // The miniplayer plays the video of the watch page, which stays in the document
        (video.closest('ytd-miniplayer') &&
          document.querySelector('ytd-watch-flexy')?.getAttribute('video-id'));

  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

async function loadSegments(id, video) {
  videoId = id;
  segments = [];
  seekTime = NaN;
  hideNotification();
  removeMarkers();

  if (!id) return;

  try {
    const result = await chrome.runtime.sendMessage({
      action: 'sponsorblock:segments',
      videoId: id,
    });

    // Ignore the result if another video was opened in the meantime
    if (id === videoId) {
      segments = result || [];
      // Mark the segments right away, as a paused video has no time updates
      update(video);
    }
  } catch {
    // The extension context is invalidated after an update
  }
}

function hideNotification() {
  notification?.remove();
  notification = null;
}

function showNotification(video, segment) {
  hideNotification();

  const host = document.createElement('ghostery-sponsorblock');
  const shadowRoot = host.attachShadow({ mode: __DEBUG__ ? 'open' : 'closed' });

  shadowRoot.innerHTML = /* html */ `
    <style>
      :host {
        all: initial;
        position: absolute;
        left: 12px;
        bottom: 64px;
        z-index: 100;
      }

      #notification {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 6px 6px 10px;
        border-radius: 8px;
        background: rgba(28, 28, 28, 0.9);
        color: #fff;
        font: 500 14px/20px Roboto, Arial, sans-serif;
        animation: show 0.2s ease-out;
      }

      button {
        all: unset;
        padding: 2px 8px;
        border-radius: 4px;
        background: rgba(255, 255, 255, 0.15);
        cursor: pointer;
      }

      button:hover {
        background: rgba(255, 255, 255, 0.25);
      }

      button:focus-visible {
        outline: 2px solid #fff;
      }

      @keyframes show {
        from {
          opacity: 0;
          transform: translateY(8px);
        }
      }
    </style>
    <div id="notification" role="status">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path fill-rule="evenodd" clip-rule="evenodd" d="M14.6041 13.2868C13.9406 11.761 13.8264 10.4682 13.8085 9.9602V5.78079C13.8085 2.58804 11.2074 0 7.99899 0C4.79019 0 2.18898 2.58804 2.18898 5.78079V10.0206C2.16419 10.5671 2.03381 11.8204 1.39588 13.2868C0.53845 15.2572 1.24806 15.0223 1.88366 14.8603C2.51917 14.6988 3.93848 14.0659 4.38187 14.8455C4.82508 15.6248 5.19483 16.3016 6.22953 15.8603C7.26432 15.4192 7.75192 15.2722 7.89966 15.2722H8.10064C8.2482 15.2722 8.73598 15.4192 9.77068 15.8603C10.8054 16.3016 11.1749 15.6248 11.6184 14.8455C12.0616 14.0659 13.4809 14.6988 14.1165 14.8603C14.7522 15.0223 15.4614 15.2572 14.6041 13.2868ZM6.20572 3.15214C6.83148 3.15214 7.33877 3.95083 7.33877 4.9364C7.33877 5.92188 6.83148 6.72084 6.20572 6.72084C5.57996 6.72084 5.07259 5.92188 5.07259 4.9364C5.07259 3.95083 5.57996 3.15214 6.20572 3.15214ZM7.99898 10.2839C6.62004 10.2839 5.45925 8.93357 5.10946 7.43105C5.78506 8.3552 6.82782 8.94911 7.99898 8.94911C9.17006 8.94911 10.2127 8.3552 10.8884 7.43105C10.5386 8.93357 9.37766 10.2839 7.99898 10.2839ZM9.79224 6.72084C9.16603 6.72084 8.65892 5.92188 8.65892 4.9364C8.65892 3.95083 9.16603 3.15214 9.79224 3.15214C10.4184 3.15214 10.9253 3.95083 10.9253 4.9364C10.9253 5.92188 10.4184 6.72084 9.79224 6.72084Z"/>
      </svg>
      <span></span>
      <button></button>
    </div>
  `;

  shadowRoot.querySelector('span').textContent = chrome.i18n.getMessage('sponsorblock_skipped');

  const button = shadowRoot.querySelector('button');
  button.textContent = chrome.i18n.getMessage('sponsorblock_undo');
  button.addEventListener('click', () => {
    video.currentTime = segment.start;
    hideNotification();
  });

  // Keep the player from handling the interactions (e.g. play/pause on click or space)
  for (const type of [
    'click',
    'dblclick',
    'mousedown',
    'pointerdown',
    'touchstart',
    'keydown',
    'keypress',
    'keyup',
  ]) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  (video.closest('.html5-video-player') || video.parentElement).appendChild(host);
  setTimeout(() => host.remove(), NOTIFICATION_TIMEOUT);

  notification = host;
}

function removeMarkers() {
  markers?.remove();
  markers = null;
  label.remove();
}

// Marks the segments on the player timeline (styled by sponsorblock.css)
function renderMarkers(video, videoSegments) {
  removeMarkers();

  const bar = video.closest('.html5-video-player')?.querySelector('.ytp-progress-bar');
  if (!bar || !Number.isFinite(video.duration)) return;

  markers = document.createElement('ghostery-sponsorblock-markers');
  markersDuration = video.duration;

  for (const { start, end } of videoSegments) {
    // A segment can end after the video, if it was edited later
    const width = Math.min(end, video.duration) - start;
    if (width <= 0) continue;

    const marker = document.createElement('div');
    marker.style.left = `${(start / video.duration) * 100}%`;
    marker.style.width = `${(width / video.duration) * 100}%`;
    markers.appendChild(marker);
  }

  bar.appendChild(markers);
}

// Reload the segments with the next update when the feature is switched
chrome.storage.local.onChanged.addListener(({ options }) => {
  if (
    options?.oldValue?.distractions?.sponsorBlock !== options?.newValue?.distractions?.sponsorBlock
  ) {
    loadSegments(null);
  }
});

function update(video) {
  // Videos without ID, like previews on hover, are left alone
  const id = getVideoId(video);
  if (!id) return;

  if (id !== videoId) {
    loadSegments(id, video);
    return;
  }

  // The duration and the time are of the ad while it is showing
  if (!segments.length || video.closest('.ad-showing')) return;

  const videoSegments = getVideoSegments(video);

  // YouTube can re-render the progress bar, and the duration can change
  if (!markers?.isConnected || markersDuration !== video.duration) {
    renderMarkers(video, videoSegments);
  }

  // Skip only during playback. While seeking, the time is already updated,
  // but the seeking event, which sets the seek time, can still be pending.
  if (video.paused || video.seeking) return;

  const time = video.currentTime;
  const segment = videoSegments.find((s) => contains(s, time) && !contains(s, seekTime));

  if (segment) {
    skipping = true;
    video.currentTime = segment.end;
    showNotification(video, segment);
  }
}

// Media events do not bubble, but they can be captured on the document.
// The duration changes when a video is loaded, also if it does not play.
for (const type of ['durationchange', 'timeupdate']) {
  document.addEventListener(
    type,
    ({ target }) => {
      if (target instanceof HTMLVideoElement) update(target);
    },
    true,
  );
}

document.addEventListener(
  'pointermove',
  ({ target, clientX }) => {
    const player = markers?.closest('.html5-video-player');
    if (!player?.contains(target)) return;

    const pill = player.querySelector('.ytp-tooltip-progress-bar-pill');
    const hovered = [...markers.children].some((marker) => {
      const { left, right } = marker.getBoundingClientRect();
      return clientX >= left && clientX <= right;
    });

    if (!pill || !hovered) {
      label.remove();
    } else if (label.parentElement !== pill) {
      pill.appendChild(label);
    }
  },
  true,
);

document.addEventListener(
  'seeking',
  ({ target: video }) => {
    if (!(video instanceof HTMLVideoElement) || !getVideoId(video)) return;

    if (skipping) {
      skipping = false;
    } else {
      seekTime = video.currentTime;
    }
  },
  true,
);
