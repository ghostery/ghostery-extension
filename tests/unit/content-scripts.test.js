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

import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';

import { MODE_DEFAULT, MODE_ZAP } from '/store/options.js';

const originalChrome = globalThis.chrome;
const originalBrowser = globalThis.browser;
const originalFirefox = globalThis.__FIREFOX__;
let importCounter = 0;

afterEach(() => {
  globalThis.chrome = originalChrome;
  globalThis.browser = originalBrowser;
  globalThis.__FIREFOX__ = originalFirefox;
});

async function importContentScripts() {
  const { contentScripts } = await import(
    `../../src/background/adblocker/content-scripts.js?test=${importCounter++}`
  );
  return contentScripts;
}

// Pauses `example.com` and its subdomains
const PAUSED_EXAMPLE_COM = {
  mode: MODE_DEFAULT,
  paused: { 'example.com': { revokeAt: 0 } },
  zapped: {},
};

describe('content scripts registry', () => {
  describe('chrome.userScripts', () => {
    // Registered ids survive service worker restarts, so `persisted` are
    // registrations made before the module was loaded
    async function setup(persisted = []) {
      const scripts = new Set(persisted);

      globalThis.chrome = {
        userScripts: {
          register: async ([{ id }]) => {
            if (scripts.has(id)) throw new Error(`Duplicate script ID '${id}'`);
            scripts.add(id);
          },
          update: async ([{ id }]) => {
            scripts.add(id);
          },
          unregister: async ({ ids }) => {
            if (ids.some((id) => !scripts.has(id))) throw new Error('Nonexistent script ID');
            for (const id of ids) scripts.delete(id);
          },
          getScripts: async () => [...scripts].map((id) => ({ id })),
        },
      };

      return { contentScripts: await importContentScripts(), scripts };
    }

    it('drops all own registrations without options', async () => {
      const { contentScripts, scripts } = await setup([
        'ghostery-scriptlet:MAIN:www.example.com',
        'other:www.example.com',
      ]);
      await contentScripts.register('other.com', { MAIN: 'code', ISOLATED: 'code' });

      contentScripts.unregisterAll();
      await setImmediate();

      assert.equal(contentScripts.isRegistered('other.com'), false);
      assert.deepEqual([...scripts], ['other:www.example.com']);
    });

    it('drops registrations of hostnames paused by the options', async () => {
      const { contentScripts, scripts } = await setup([
        'ghostery-scriptlet:MAIN:example.com',
        'ghostery-scriptlet:MAIN:www.example.com',
        'ghostery-scriptlet:ISOLATED:www.example.com',
        'ghostery-scriptlet:MAIN:notexample.com',
        'other:www.example.com',
      ]);
      await contentScripts.register('sub.example.com', { MAIN: 'code', ISOLATED: '' });
      await contentScripts.register('other.com', { MAIN: 'code', ISOLATED: '' });

      contentScripts.unregisterAll(PAUSED_EXAMPLE_COM);
      await setImmediate();

      assert.equal(contentScripts.isRegistered('sub.example.com'), false);
      assert.equal(contentScripts.isRegistered('other.com'), true);
      assert.deepEqual([...scripts].sort(), [
        'ghostery-scriptlet:MAIN:notexample.com',
        'ghostery-scriptlet:MAIN:other.com',
        'other:www.example.com',
      ]);
    });

    it('drops registrations of hostnames not zapped in zap mode', async () => {
      const { contentScripts, scripts } = await setup([
        'ghostery-scriptlet:MAIN:www.example.com',
        'ghostery-scriptlet:MAIN:other.com',
      ]);

      contentScripts.unregisterAll({
        mode: MODE_ZAP,
        paused: {},
        zapped: { 'example.com': true },
      });
      await setImmediate();

      assert.deepEqual([...scripts], ['ghostery-scriptlet:MAIN:www.example.com']);
    });

    it('keeps a hostname registered again while the registrations are read', async () => {
      const { contentScripts, scripts } = await setup();
      await contentScripts.register('www.example.com', { MAIN: 'code', ISOLATED: '' });

      const { promise, resolve } = Promise.withResolvers();
      const { getScripts } = chrome.userScripts;
      chrome.userScripts.getScripts = () => promise.then(getScripts);

      contentScripts.unregisterAll(PAUSED_EXAMPLE_COM);
      assert.equal(contentScripts.isRegistered('www.example.com'), false);

      // The next navigation after the site is resumed
      await contentScripts.register('www.example.com', { MAIN: 'code', ISOLATED: '' });

      resolve();
      await setImmediate();

      assert.equal(contentScripts.isRegistered('www.example.com'), true);
      assert.deepEqual([...scripts], ['ghostery-scriptlet:MAIN:www.example.com']);
    });
  });

  describe('browser.contentScripts', () => {
    async function setup() {
      const scripts = new Set();

      globalThis.__FIREFOX__ = true;
      globalThis.browser = {
        contentScripts: {
          register: async ({ matches }) => {
            const script = {
              matches,
              unregister: async () => scripts.delete(script),
            };
            scripts.add(script);
            return script;
          },
        },
      };

      return { contentScripts: await importContentScripts(), scripts };
    }

    it('drops registrations of hostnames paused by the options', async () => {
      const { contentScripts, scripts } = await setup();
      await contentScripts.register('www.example.com', { MAIN: 'code', ISOLATED: 'code' });
      await contentScripts.register('other.com', { MAIN: 'code', ISOLATED: '' });

      contentScripts.unregisterAll(PAUSED_EXAMPLE_COM);

      assert.equal(contentScripts.isRegistered('www.example.com'), false);
      assert.equal(contentScripts.isRegistered('other.com'), true);
      assert.deepEqual(
        [...scripts].map(({ matches }) => matches[0]),
        ['https://other.com/*'],
      );
    });
  });
});
