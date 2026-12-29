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

import { isUserScriptsSupported } from '/utils/user-scripts.js';
import { isWebkit } from '/utils/browser-info.js';
import sequence from '/utils/sequence.js';

import { openNotification, closeNotification } from './notifications.js';
import { getSponsorSegments } from './sponsorblock.js';

// Number of visits on YouTube, after which the share notification shows up
const SHARE_VISITS_THRESHOLD = __DEBUG__ ? 1 : 500;

// Visits can come from many tabs at once, so the counter updates one by one
const countVisit = sequence(async () => {
  const { visits } = await store.resolve(Youtube);
  await store.set(Youtube, { visits: visits + 1 });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (!tabId || !sender.url) return false;

  const hostname = new URL(sender.url).hostname;

  switch (msg.action) {
    case 'youtube:sponsor-segments': {
      getSponsorSegments(msg.videoId, hostname).then(sendResponse, (error) => {
        console.warn('[youtube] Failed to load sponsor segments:', error);
        sendResponse([]);
      });
      return true;
    }

    case 'youtube:ads': {
      console.log('[youtube] Ad detected while playing a video');
      (async () => {
        if (__CHROMIUM__ && !isWebkit() && !isUserScriptsSupported()) {
          const options = await store.resolve(Options);

          if (__DEBUG__ || !getPausedDetails(options, hostname)) {
            openNotification({
              id: 'youtube-ads',
              tabId,
              shownLimit: 5,
              delay: 60 * 60 * 1000, // 1 hour
            });
          }
        }
      })();

      break;
    }

    case 'youtube:wall': {
      (async () => {
        // User's choice to not show the notification again
        const { wall } = await store.resolve(Youtube);
        if (!wall) return;

        const options = await store.resolve(Options);
        if (getPausedDetails(options, hostname)) return;

        openNotification({ id: 'youtube-wall', tabId });
      })();

      break;
    }

    case 'youtube:navigate': {
      closeNotification(tabId);
      break;
    }

    case 'youtube:visit': {
      (async () => {
        // Visits with ad blocking off or Ghostery paused show ads, so they don't count
        const options = await store.resolve(Options);
        if (!options.blockAds || getPausedDetails(options, hostname)) return;

        countVisit();
      })();

      break;
    }

    case 'youtube:video-end': {
      (async () => {
        // The notification claims zero ads, which isn't true with ad blocking off or Ghostery paused
        const options = await store.resolve(Options);
        if (!options.blockAds || getPausedDetails(options, hostname)) return;

        const { visits } = await store.resolve(Youtube);

        if (visits >= SHARE_VISITS_THRESHOLD) {
          openNotification({ id: 'youtube-share', tabId, shownLimit: 1 });
        }
      })();

      break;
    }
  }

  return false;
});
