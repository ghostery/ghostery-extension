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
import { setImmediate } from 'node:timers/promises';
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

describe('SponsorBlock playback', () => {
  async function setup(t, getSegments) {
    const events = {};
    class Video {
      isConnected = true;
      duration = 60;
      currentTime = 10;
      closest(selector) {
        if (selector === '#movie_player' || (selector === '.ad-showing' && this.ad))
          return this.player;
      }
    }
    const video = new Video();
    const overlay = {
      mark() {},
      remove() {},
      notify(undo) {
        this.undo = undo;
      },
    };
    video.player = { overlay };
    t.mock.module('../../src/content_scripts/sponsorblock/overlay.js', {
      exports: { createOverlay: (player) => player.overlay },
    });
    const { setupSponsorBlock } = await import('../../src/content_scripts/sponsorblock/index.js');

    const originalChrome = global.chrome;
    t.after(() => {
      global.chrome = originalChrome;
      delete global.HTMLVideoElement;
      delete global.document;
      delete global.window;
      delete global.location;
    });
    global.HTMLVideoElement = Video;
    global.location = new URL(`https://${HOST}/watch?v=${VIDEO_ID}`);
    global.window = new EventTarget();
    global.document = {
      querySelectorAll: () => [],
      querySelector: () => video,
      addEventListener: (type, cb) => (events[type] = () => cb({ target: video })),
    };
    global.chrome = {
      runtime: { sendMessage: getSegments },
      storage: {
        local: {
          get: async () => ({ youtube: { sponsorBlock: true } }),
          onChanged: { addListener: (cb) => (events.change = cb) },
        },
      },
    };
    setupSponsorBlock('navigate');
    await setImmediate();
    return { video, events, overlay };
  }

  it('respects Undo and manual seeks but ignores ad seeks and stale durations', async (t) => {
    const { video, events, overlay } = await setup(t, async () => [
      { start: 10, end: 15, duration: 62 },
      { start: 20, end: 30, duration: 0 },
    ]);
    assert.equal(video.currentTime, 10);
    video.duration = 61;
    events.durationchange();
    assert.equal(video.currentTime, 15);
    events.seeking();
    overlay.undo();
    assert.equal(video.currentTime, 10);
    video.currentTime = 9.999999;
    events.seeking();
    video.currentTime = 11;
    events.timeupdate();
    assert.equal(video.currentTime, 11);

    video.currentTime = 22;
    events.seeking();
    events.timeupdate();
    assert.equal(video.currentTime, 22);
    video.ad = true;
    video.currentTime = 12;
    events.seeking();
    events.timeupdate();
    assert.equal(video.currentTime, 12);
    video.ad = false;
    events.timeupdate();
    assert.equal(video.currentTime, 15);
  });

  it('keeps Undo when the player changes, but not when the video ID changes', async (t) => {
    const { video, events, overlay } = await setup(t, async () => [
      { start: 10, end: 20, duration: 60 },
    ]);
    assert.equal(video.currentTime, 20);
    events.seeking();
    overlay.undo();
    events.seeking();

    video.currentTime = 12;
    video.player = { overlay };
    events.timeupdate();
    await setImmediate();
    assert.equal(video.currentTime, 12);

    global.location.search = '?v=otherVideo1';
    events.timeupdate();
    await setImmediate();
    assert.equal(video.currentTime, 20);
  });

  it('discards a pending lookup even if the same video is enabled again', async (t) => {
    const pending = Promise.withResolvers();
    const requests = [pending.promise, Promise.resolve([{ start: 20, end: 27, duration: 60 }])];
    const { video, events } = await setup(t, () => requests.shift());
    events.change({ youtube: { newValue: { sponsorBlock: false } } });
    events.change({ youtube: { newValue: { sponsorBlock: true } } });
    pending.resolve([{ start: 9, end: 17, duration: 60 }]);
    await setImmediate();
    assert.equal(video.currentTime, 10);
    video.currentTime = 21;
    events.timeupdate();
    assert.equal(video.currentTime, 27);
  });
});
