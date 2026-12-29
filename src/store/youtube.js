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

import { safeForStorage } from '/utils/storage.js';

export const YOUTUBE_DOMAIN = 'youtube.com';

// Website settings apply to all YouTube hosts. Keep the visit counter on reset.
export const DEFAULT_YOUTUBE_SETTINGS = {
  wall: true,
  sponsorBlock: false,
};

const Youtube = {
  // Navigations on YouTube, both full page loads and in-app navigations
  visits: 0,

  ...DEFAULT_YOUTUBE_SETTINGS,

  [store.connect]: {
    async get() {
      const { youtube = {}, youtubeDontAsk } = await chrome.storage.local.get([
        'youtube',
        'youtubeDontAsk',
      ]);

      // TODO: Clean up the migration of the legacy key in a future release
      if (youtubeDontAsk) {
        youtube.wall = false;

        await chrome.storage.local.set({ youtube });
        await chrome.storage.local.remove('youtubeDontAsk');
      }

      return youtube;
    },
    async set(_, values) {
      await chrome.storage.local.set({ youtube: safeForStorage(values) });
      return values;
    },
  },
};

chrome.storage.onChanged.addListener((changes) => {
  if (changes['youtube']) store.clear(Youtube, false);
});

export default Youtube;
