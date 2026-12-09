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

import { describe, it, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

import { fetchSponsorSegments } from '../../src/utils/sponsorblock.js';

const VIDEO_ID = '1H8_tk_dMLw';
// First 5 characters of sha256('1H8_tk_dMLw')
const HASH_PREFIX = '5f6b3';

function mockFetch(status, body) {
  return mock.method(
    globalThis,
    'fetch',
    async () => new Response(JSON.stringify(body), { status }),
  );
}

describe('fetchSponsorSegments', () => {
  afterEach(() => mock.restoreAll());

  it('queries the API with the hash prefix of the video ID only', async () => {
    const fetch = mockFetch(404, []);

    await fetchSponsorSegments(VIDEO_ID);

    const url = fetch.mock.calls[0].arguments[0];
    assert.equal(url, `https://sponsor.ajay.app/api/skipSegments/${HASH_PREFIX}?category=sponsor`);
    assert.ok(!url.includes(VIDEO_ID));
  });

  it('returns the segments of the requested video', async () => {
    mockFetch(200, [
      { videoID: 'otherVideo1', segments: [{ segment: [1, 2], actionType: 'skip' }] },
      {
        videoID: VIDEO_ID,
        segments: [
          { segment: [3.662, 36.322], actionType: 'skip', videoDuration: 1224.241 },
          { segment: [100, 120.5], actionType: 'skip', videoDuration: 0 },
        ],
      },
    ]);

    assert.deepEqual(await fetchSponsorSegments(VIDEO_ID), [
      { start: 3.662, end: 36.322, duration: 1224.241 },
      { start: 100, end: 120.5, duration: 0 },
    ]);
  });

  it('returns only the segments to skip', async () => {
    mockFetch(200, [
      {
        videoID: VIDEO_ID,
        segments: [
          { segment: [1, 2], actionType: 'skip', videoDuration: 600 },
          { segment: [3, 4], actionType: 'mute', videoDuration: 600 },
          { segment: [0, 0], actionType: 'full', videoDuration: 600 },
        ],
      },
    ]);

    assert.deepEqual(await fetchSponsorSegments(VIDEO_ID), [{ start: 1, end: 2, duration: 600 }]);
  });

  it('returns no segments when the video is not in the response', async () => {
    mockFetch(200, [
      { videoID: 'otherVideo1', segments: [{ segment: [1, 2], actionType: 'skip' }] },
    ]);
    assert.deepEqual(await fetchSponsorSegments(VIDEO_ID), []);
  });

  it('returns no segments when the API responds with 404', async () => {
    mockFetch(404, []);
    assert.deepEqual(await fetchSponsorSegments(VIDEO_ID), []);
  });

  it('throws on other API errors', async () => {
    mockFetch(500, {});
    await assert.rejects(fetchSponsorSegments(VIDEO_ID));
  });
});
