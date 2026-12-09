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
import { fetchSponsorSegments } from '/utils/sponsorblock.js';

async function getSegments(videoId, url) {
  const options = await store.resolve(Options);

  if (!options.distractions.sponsorBlock || getPausedDetails(options, new URL(url).hostname)) {
    return [];
  }

  return fetchSponsorSegments(videoId);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action !== 'sponsorblock:segments' || !sender.url) return false;

  getSegments(msg.videoId, sender.url).then(sendResponse, (e) => {
    console.warn('[sponsorblock] Failed to get segments:', e);
    sendResponse([]);
  });

  return true;
});
