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

import { afterEach, describe, it, mock } from 'node:test';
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
  const { contentScriptsRegistry } = await import(
    `../../src/background/adblocker/content-scripts.js?test=${importCounter++}`
  );
  return contentScriptsRegistry;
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

      return { contentScriptsRegistry: await importContentScripts(), scripts };
    }

    it('registers a hostname only once', async () => {
      const { contentScriptsRegistry } = await setup();
      const register = mock.method(chrome.userScripts, 'register');

      await Promise.all([
        contentScriptsRegistry.register('www.example.com', { MAIN: 'code', ISOLATED: '' }),
        contentScriptsRegistry.register('www.example.com', { MAIN: 'code', ISOLATED: '' }),
      ]);

      assert.equal(register.mock.callCount(), 1);
    });

    it('drops all own registrations without options', async () => {
      const { contentScriptsRegistry, scripts } = await setup([
        'ghostery-scriptlet:MAIN:www.example.com',
        'other:www.example.com',
      ]);
      await contentScriptsRegistry.register('other.com', { MAIN: 'code', ISOLATED: 'code' });

      contentScriptsRegistry.unregisterAll();
      await setImmediate();

      assert.equal(contentScriptsRegistry.isRegistered('other.com'), false);
      assert.deepEqual([...scripts], ['other:www.example.com']);
    });

    it('drops registrations of hostnames paused by the options', async () => {
      const { contentScriptsRegistry, scripts } = await setup([
        'ghostery-scriptlet:MAIN:example.com',
        'ghostery-scriptlet:MAIN:www.example.com',
        'ghostery-scriptlet:ISOLATED:www.example.com',
        'ghostery-scriptlet:MAIN:notexample.com',
        'other:www.example.com',
      ]);
      await contentScriptsRegistry.register('sub.example.com', { MAIN: 'code', ISOLATED: '' });
      await contentScriptsRegistry.register('other.com', { MAIN: 'code', ISOLATED: '' });

      contentScriptsRegistry.unregisterAll(PAUSED_EXAMPLE_COM);
      await setImmediate();

      assert.equal(contentScriptsRegistry.isRegistered('sub.example.com'), false);
      assert.equal(contentScriptsRegistry.isRegistered('other.com'), true);
      assert.deepEqual([...scripts].sort(), [
        'ghostery-scriptlet:MAIN:notexample.com',
        'ghostery-scriptlet:MAIN:other.com',
        'other:www.example.com',
      ]);
    });

    it('drops registrations of hostnames not zapped in zap mode', async () => {
      const { contentScriptsRegistry, scripts } = await setup([
        'ghostery-scriptlet:MAIN:www.example.com',
        'ghostery-scriptlet:MAIN:other.com',
      ]);

      contentScriptsRegistry.unregisterAll({
        mode: MODE_ZAP,
        paused: {},
        zapped: { 'example.com': true },
      });
      await setImmediate();

      assert.deepEqual([...scripts], ['ghostery-scriptlet:MAIN:www.example.com']);
    });

    it('keeps a hostname registered again while the registrations are read', async () => {
      const { contentScriptsRegistry, scripts } = await setup();
      await contentScriptsRegistry.register('www.example.com', { MAIN: 'code', ISOLATED: '' });

      const { promise, resolve } = Promise.withResolvers();
      const { getScripts } = chrome.userScripts;
      chrome.userScripts.getScripts = () => promise.then(getScripts);

      contentScriptsRegistry.unregisterAll(PAUSED_EXAMPLE_COM);
      assert.equal(contentScriptsRegistry.isRegistered('www.example.com'), false);

      // The next navigation after the site is resumed
      await contentScriptsRegistry.register('www.example.com', { MAIN: 'code', ISOLATED: '' });

      resolve();
      await setImmediate();

      assert.equal(contentScriptsRegistry.isRegistered('www.example.com'), true);
      assert.deepEqual([...scripts], ['ghostery-scriptlet:MAIN:www.example.com']);
    });

    // Callers use `contentScriptsRegistry?.`, which needs null (not false) without the registry
    it('is null when user scripts are not allowed', async () => {
      globalThis.chrome = {
        userScripts: {
          getScripts: () => {
            throw new Error('The userScripts API is not available');
          },
        },
      };

      assert.equal(await importContentScripts(), null);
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

      return { contentScriptsRegistry: await importContentScripts(), scripts };
    }

    it('registers a hostname only once', async () => {
      const { contentScriptsRegistry } = await setup();
      const register = mock.method(browser.contentScripts, 'register');

      await Promise.all([
        contentScriptsRegistry.register('www.example.com', { MAIN: 'code', ISOLATED: '' }),
        contentScriptsRegistry.register('www.example.com', { MAIN: 'code', ISOLATED: '' }),
      ]);

      assert.equal(register.mock.callCount(), 1);
    });

    it('drops registrations of hostnames paused by the options', async () => {
      const { contentScriptsRegistry, scripts } = await setup();
      await contentScriptsRegistry.register('www.example.com', { MAIN: 'code', ISOLATED: 'code' });
      await contentScriptsRegistry.register('other.com', { MAIN: 'code', ISOLATED: '' });

      contentScriptsRegistry.unregisterAll(PAUSED_EXAMPLE_COM);

      assert.equal(contentScriptsRegistry.isRegistered('www.example.com'), false);
      assert.equal(contentScriptsRegistry.isRegistered('other.com'), true);
      assert.deepEqual(
        [...scripts].map(({ matches }) => matches[0]),
        ['https://other.com/*'],
      );
    });
  });
});
