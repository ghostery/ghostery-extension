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

import { setupSponsorBlock } from './sponsorblock/index.js';

const WALL_SELECTORS = [
  // Based on https://github.com/AdguardTeam/AdguardFilters/blob/e5ae8e3194f8d18bdcc660d4c42282e4a96ca5b9/AnnoyancesFilter/Popups/sections/antiadblock.txt#L2044
  'ytd-watch-flexy:not([hidden]) ytd-enforcement-message-view-model > div.ytd-enforcement-message-view-model',

  'yt-playability-error-supported-renderers#error-screen ytd-enforcement-message-view-model',
  'tp-yt-paper-dialog .ytd-enforcement-message-view-model',

  // Mobile site (m.youtube.com), shown in a dialog or in the player
  'yt-enforcement-message-view-model > div',
];

const AD_SELECTORS = ['.html5-video-player.ad-showing'];

// The main player's video (desktop and mobile site), other players show previews
const VIDEO_SELECTORS = ['#movie_player video'];

// The YouTube Premium logo, which replaces the regular one for its members (desktop and mobile site)
const PREMIUM_SELECTORS = ['ytd-logo[is-red-logo]', 'c3-icon.full-logo-red'];

// DEBUG: Add the homepage selectors to test the wall without blocking other notifications
if (__DEBUG__) {
  WALL_SELECTORS.push(
    'ytd-browse[page-subtype="home"]:not([hidden])',
    'ytm-browse [tab-identifier="FEwhat_to_watch"]',
  );
}

// The mobile site (m.youtube.com) is a different app, which dispatches its own navigation events
const MOBILE = location.hostname === 'm.youtube.com';
const NAVIGATE_START_EVENT = MOBILE ? 'state-navigatestart' : 'yt-navigate-start';
const NAVIGATE_FINISH_EVENT = MOBILE ? 'state-navigateend' : 'yt-navigate-finish';

function detectWall(cb) {
  let timeout = null;

  const observer = new MutationObserver(() => {
    if (timeout) return;

    timeout = setTimeout(() => {
      if (document.querySelector(WALL_SELECTORS)?.clientHeight > 0) {
        try {
          cb();
        } catch {
          /* ignore */
        }
      } else {
        timeout = null;
      }
    }, 1000 /* 1 second delay */);
  });

  window.addEventListener(
    NAVIGATE_START_EVENT,
    () => {
      clearTimeout(timeout);
      timeout = null;
    },
    { capture: true },
  );

  document.addEventListener('DOMContentLoaded', () => {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['src', 'style'],
    });
  });
}

function detectAd(cb) {
  let adShowing = false;

  const check = () => {
    const showing = !!document.querySelector(AD_SELECTORS);

    if (showing !== adShowing) {
      adShowing = showing;

      // Call the callback with 1 second delay to avoid glitch with YouTube UI being created
      if (showing) setTimeout(cb, 1000);
    }
  };

  const observer = new MutationObserver(check);

  document.addEventListener('DOMContentLoaded', () => {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['class'],
    });

    check();
  });
}

function detectVisit(cb) {
  // YouTube is a single-page app, so it fires the event
  // after the first load and after each in-app navigation
  window.addEventListener(NAVIGATE_FINISH_EVENT, () => cb(), { capture: true });
}

function detectVideoEnd(cb) {
  // Media events do not bubble, so the listener uses the capture phase
  document.addEventListener(
    'ended',
    (event) => {
      // Skip other players (like previews), ads, videos outside of the watch page
      // and YouTube Premium members, who watch without ads anyway
      if (
        event.target.matches(VIDEO_SELECTORS) &&
        location.pathname === '/watch' &&
        !document.querySelector(AD_SELECTORS) &&
        !document.querySelector(PREMIUM_SELECTORS)
      ) {
        cb();
      }
    },
    { capture: true },
  );
}

setupSponsorBlock(NAVIGATE_FINISH_EVENT);

if (!chrome.extension.inIncognitoContext) {
  if (__CHROMIUM__) {
    detectAd(() => {
      chrome.runtime.sendMessage({ action: 'youtube:ads' });
    });
  }

  detectWall(() => {
    chrome.runtime.sendMessage({ action: 'youtube:wall' });

    window.addEventListener(
      NAVIGATE_START_EVENT,
      () => {
        chrome.runtime.sendMessage({ action: 'youtube:navigate' });
      },
      { once: true, capture: true },
    );
  });

  detectVisit(() => {
    chrome.runtime.sendMessage({ action: 'youtube:visit' });
  });

  detectVideoEnd(() => {
    chrome.runtime.sendMessage({ action: 'youtube:video-end' });
  });
}
