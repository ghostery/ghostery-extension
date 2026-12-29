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

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { store } from 'hybrids';

import Options, { GLOBAL_PAUSE_ID, MODE_ZAP } from '/store/options.js';
import Youtube from '/store/youtube.js';

global.__DEBUG__ = false;
global.__STAGING__ = false;
const { getSponsorSegments } = await import('../../src/background/sponsorblock.js');

const VIDEO_ID = '1H8_tk_dMLw';
const HOST = 'www.youtube.com';

describe('SponsorBlock', () => {
  beforeEach(() => {
    store.sync(Youtube, { sponsorBlock: true });
    store.sync(Options, {});
  });

  it('never contacts SponsorBlock by default, outside YouTube or while paused', async (t) => {
    const fetch = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response(null, { status: 404 }),
    );
    store.sync(Youtube, { visits: 42 });
    assert.deepEqual(await getSponsorSegments(VIDEO_ID, HOST), []);

    store.sync(Youtube, { sponsorBlock: true });
    await getSponsorSegments(VIDEO_ID, 'notyoutube.com');
    await getSponsorSegments('invalid', HOST);
    store.sync(Options, { paused: { 'youtube.com': {} } });
    await getSponsorSegments(VIDEO_ID, HOST);
    store.sync(Options, { paused: { [GLOBAL_PAUSE_ID]: {} } });
    await getSponsorSegments(VIDEO_ID, 'm.youtube.com');
    store.sync(Options, { mode: MODE_ZAP, zapped: { [HOST]: true } });
    await getSponsorSegments(VIDEO_ID, 'm.youtube.com');
    assert.equal(fetch.mock.callCount(), 0);
    assert.deepEqual(await getSponsorSegments(VIDEO_ID, HOST), []);
    assert.equal(fetch.mock.callCount(), 1);
  });

  it('requests only the hash prefix and selects valid sponsor skips for this video', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      Response.json([
        { videoID: 'otherVideo1', segments: [{ actionType: 'skip', segment: [1, 2] }] },
        {
          videoID: VIDEO_ID,
          segments: [
            { actionType: 'skip', category: 'sponsor', segment: [0, 9.25], videoDuration: 123 },
            { actionType: 'mute', segment: [12, 15] },
            { actionType: 'full', segment: [0, 0] },
            { actionType: 'skip', category: 'intro', segment: [20, 29] },
            { actionType: 'skip', segment: [30, 21] },
            { actionType: 'skip', segment: [41, '49'] },
            { actionType: 'skip', segment: [60, 72] },
          ],
        },
      ]),
    );

    assert.deepEqual(await getSponsorSegments(VIDEO_ID, 'm.youtube.com'), [
      { start: 0, end: 9.25, duration: 123 },
      { start: 60, end: 72, duration: 0 },
    ]);
    const [url, options] = fetch.mock.calls[0].arguments;
    assert.equal(url, 'https://sponsor.ajay.app/api/skipSegments/5f6b3?category=sponsor');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
  });

  it('distinguishes a missing video or bucket from a service error', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
      Response.json([{ videoID: 'other' }]),
    );
    assert.deepEqual(await getSponsorSegments(VIDEO_ID, HOST), []);
    fetch.mock.mockImplementation(async () => new Response(null, { status: 404 }));
    assert.deepEqual(await getSponsorSegments(VIDEO_ID, HOST), []);
    fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
    await assert.rejects(getSponsorSegments(VIDEO_ID, HOST), /503/);
  });
});
