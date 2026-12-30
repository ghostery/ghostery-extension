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

const originalChrome = globalThis.chrome;
const moduleMocks = [];
let importCounter = 0;

afterEach(() => {
  for (const moduleMock of moduleMocks.splice(0)) moduleMock.restore();
  globalThis.chrome = originalChrome;
});

// The converter returns `rules` as they are, and `unsupported` lists the regexes
// that `isRegexSupported()` rejects
async function setup(rules, unsupported = []) {
  moduleMocks.push(
    mock.module('@ghostery/urlfilter2dnr', {
      exports: { convertWithAdguard: async () => ({ rules, errors: [] }) },
    }),
  );

  const isRegexSupported = mock.fn(async ({ regex }) =>
    unsupported.includes(regex)
      ? { isSupported: false, reason: 'memoryLimitExceeded' }
      : { isSupported: true },
  );

  globalThis.chrome = { declarativeNetRequest: { isRegexSupported } };

  const { default: convert } = await import(
    `../../src/utils/dnr-converter.js?test=${importCounter++}`
  );

  return { convert, isRegexSupported };
}

function regexRule(regexFilter, condition = {}) {
  return { action: { type: 'block' }, condition: { regexFilter, ...condition } };
}

describe('dnr-converter', () => {
  it('drops every rule with an unsupported regex', async () => {
    const rules = [
      regexRule('a+'),
      regexRule('b+'),
      { action: { type: 'block' }, condition: { urlFilter: '||example.com^' } },
      regexRule('c+'),
    ];
    const { convert } = await setup(rules, ['a+', 'b+']);

    const result = await convert(['filter']);

    assert.deepEqual(result.rules, [rules[2], rules[3]]);
    assert.equal(result.errors.length, 2);
  });

  it('checks a regex with capturing groups for a redirect using them', async () => {
    const { convert, isRegexSupported } = await setup([
      regexRule('a+'),
      {
        action: { type: 'redirect', redirect: { regexSubstitution: 'https://\\1' } },
        condition: { regexFilter: '^http://(.*)' },
      },
    ]);

    await convert(['filter']);

    assert.deepEqual(
      isRegexSupported.mock.calls.map((call) => call.arguments[0]),
      [
        { regex: 'a+', requireCapturing: false },
        { regex: '^http://(.*)', requireCapturing: true },
      ],
    );
  });
});
