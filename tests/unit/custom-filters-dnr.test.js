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

import { CUSTOM_FILTERS_ID_RANGE } from '../../src/utils/dnr.js';

const originalChrome = globalThis.chrome;
const originalDebug = globalThis.__DEBUG__;
const moduleMocks = [];
let importCounter = 0;

afterEach(() => {
  for (const moduleMock of moduleMocks.splice(0)) moduleMock.restore();
  mock.restoreAll();
  globalThis.chrome = originalChrome;
  globalThis.__DEBUG__ = originalDebug;
});

const ID = CUSTOM_FILTERS_ID_RANGE.start;

// Dynamic rules as Chrome keeps them: one update applies all of its changes or none,
// and it rejects a rule with the `invalid` regex
async function setup(existing = []) {
  const rules = new Map(existing.map((rule) => [rule.id, rule]));

  const updateDynamicRules = mock.fn(async ({ removeRuleIds = [], addRules = [] }) => {
    if (addRules.some((rule) => rule.condition.regexFilter === 'invalid')) {
      throw new Error('Invalid regex');
    }

    for (const id of removeRuleIds) rules.delete(id);
    for (const rule of addRules) rules.set(rule.id, rule);
  });

  globalThis.__DEBUG__ = false;
  globalThis.chrome = {
    declarativeNetRequest: {
      getDynamicRules: async () => [...rules.values()],
      updateDynamicRules,
    },
  };

  const updateRedirectProtectionRules = mock.fn(async () => {});

  moduleMocks.push(
    mock.module('hybrids', { exports: { store: { resolve: async () => ({}) } } }),
    mock.module('/store/options.js', { exports: { default: {} } }),
    mock.module('../../src/background/redirect-protection.js', {
      exports: { updateRedirectProtectionRules },
    }),
  );

  mock.method(console, 'info', () => {});

  const { updateDNRRules } = await import(
    `../../src/background/custom-filters/dnr.js?test=${importCounter++}`
  );

  return { updateDNRRules, rules, updateDynamicRules, updateRedirectProtectionRules };
}

describe('custom filters DNR rules', () => {
  it('replaces the previous rules in one update', async () => {
    const { updateDNRRules, rules, updateDynamicRules } = await setup([
      { id: 1, condition: { urlFilter: '||paused.com^' } },
      { id: ID, condition: { urlFilter: '||old.com^' } },
      { id: ID + 1, condition: { urlFilter: '||old.org^' } },
    ]);

    await updateDNRRules([{ action: { type: 'block' }, condition: { urlFilter: '||new.com^' } }]);

    assert.equal(updateDynamicRules.mock.callCount(), 1);
    assert.deepEqual(
      [...rules.values()].map((rule) => [rule.id, rule.condition.urlFilter]),
      [
        [1, '||paused.com^'],
        [ID, '||new.com^'],
      ],
    );
  });

  it('keeps the previous rules when the new ones are rejected', async () => {
    const previous = { id: ID, condition: { urlFilter: '||old.com^' } };
    const { updateDNRRules, rules, updateRedirectProtectionRules } = await setup([previous]);

    await assert.rejects(
      updateDNRRules([
        { action: { type: 'block' }, condition: { urlFilter: '||new.com^' } },
        { action: { type: 'block' }, condition: { regexFilter: 'invalid' } },
      ]),
      /Invalid regex/,
    );

    assert.deepEqual([...rules.values()], [previous]);
    assert.equal(updateRedirectProtectionRules.mock.callCount(), 0);
  });

  it('removes the previous rules when there are no new ones', async () => {
    const { updateDNRRules, rules, updateRedirectProtectionRules } = await setup([
      { id: ID, condition: { urlFilter: '||old.com^' } },
    ]);

    await updateDNRRules([]);

    assert.equal(rules.size, 0);
    assert.equal(updateRedirectProtectionRules.mock.callCount(), 1);
  });
});
