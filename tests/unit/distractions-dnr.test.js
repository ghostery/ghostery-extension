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

import { DISTRACTIONS_ID_RANGE } from '../../src/utils/dnr.js';

const originalChrome = globalThis.chrome;
const originalFetch = globalThis.fetch;
const moduleMocks = [];
let importCounter = 0;

afterEach(() => {
  for (const moduleMock of moduleMocks.splice(0)) moduleMock.restore();
  mock.restoreAll();
  globalThis.chrome = originalChrome;
  globalThis.fetch = originalFetch;
});

const ID = DISTRACTIONS_ID_RANGE.start;

// Dynamic rules as Chrome keeps them: one update applies all of its changes or none,
// and it rejects a rule with the `invalid` regex. The converter returns `converted`.
async function setup(existing, converted) {
  const rules = new Map(existing.map((rule) => [rule.id, rule]));

  const updateDynamicRules = mock.fn(async ({ removeRuleIds = [], addRules = [] }) => {
    if (addRules.some((rule) => rule.condition.regexFilter === 'invalid')) {
      throw new Error('Invalid regex');
    }

    for (const id of removeRuleIds) rules.delete(id);
    for (const rule of addRules) rules.set(rule.id, rule);
  });

  globalThis.chrome = {
    runtime: { getURL: (path) => path, onInstalled: { addListener: () => {} } },
    declarativeNetRequest: {
      getDynamicRules: async () => [...rules.values()],
      updateDynamicRules,
    },
  };
  globalThis.fetch = async () => ({ json: async () => ({ shorts: ['||shorts.example^'] }) });

  let listener;
  moduleMocks.push(
    mock.module('hybrids', { exports: { store: { resolve: async () => ({}) } } }),
    mock.module('/store/options.js', { exports: { default: {} } }),
    mock.module('/utils/dnr-converter.js', {
      exports: { default: async () => ({ rules: converted, errors: [] }) },
    }),
    mock.module('/utils/engines.js', {
      exports: {
        DISTRACTIONS_ENGINE: 'distractions',
        getConfig: async () => ({}),
        create: async () => {},
        init: async () => null,
        remove: () => {},
      },
    }),
    mock.module('/utils/options-observer.js', {
      exports: {
        addListener: (key, fn) => {
          listener = fn;
        },
      },
    }),
    mock.module('../../src/background/adblocker/engines.js', {
      exports: { reloadMainEngine: async () => {} },
    }),
  );

  mock.method(console, 'info', () => {});
  const consoleError = mock.method(console, 'error', () => {});

  await import(`../../src/background/distractions.js?test=${importCounter++}`);

  // The user enables the distraction
  const enable = () => listener({ shorts: true }, { shorts: false });

  return { enable, rules, updateDynamicRules, consoleError };
}

describe('distractions DNR rules', () => {
  it('replaces the previous rules in one update', async () => {
    const { enable, rules, updateDynamicRules } = await setup(
      [
        { id: 1, condition: { urlFilter: '||paused.com^' } },
        { id: ID, condition: { urlFilter: '||old.com^' } },
        { id: ID + 1, condition: { urlFilter: '||old.org^' } },
      ],
      [{ action: { type: 'block' }, condition: { urlFilter: '||shorts.example^' } }],
    );

    await enable();

    assert.equal(updateDynamicRules.mock.callCount(), 1);
    assert.deepEqual(
      [...rules.values()].map((rule) => [rule.id, rule.condition.urlFilter]),
      [
        [1, '||paused.com^'],
        [ID, '||shorts.example^'],
      ],
    );
  });

  it('keeps the previous rules when the new ones are rejected', async () => {
    const previous = { id: ID, condition: { urlFilter: '||old.com^' } };
    const { enable, rules, consoleError } = await setup(
      [previous],
      [{ action: { type: 'block' }, condition: { regexFilter: 'invalid' } }],
    );

    await enable();

    assert.deepEqual([...rules.values()], [previous]);
    assert.equal(consoleError.mock.callCount(), 1);
  });

  it('removes the previous rules when there are no new ones', async () => {
    const { enable, rules } = await setup([{ id: ID, condition: { urlFilter: '||old.com^' } }], []);

    await enable();

    assert.equal(rules.size, 0);
  });
});
