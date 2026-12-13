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

import convert from '../../src/utils/dnr-converter.js';

const originalChrome = globalThis.chrome;

afterEach(() => {
  mock.timers.reset();
  globalThis.chrome = originalChrome;
});

describe('dnr-converter', () => {
  it('removes every rule with an unsupported regexFilter', async () => {
    // Prevents the timer closing the offscreen document from outliving the test
    mock.timers.enable({ apis: ['setTimeout'] });

    globalThis.chrome = {
      runtime: {
        getURL: (path) => path,
        getContexts: async () => [{}],
        sendMessage: async () => ({
          rules: [
            { id: 1, condition: { urlFilter: '||example.org^' } },
            { id: 2, condition: { regexFilter: 'ads[0-9]+\\.example' } },
            { id: 3, condition: { regexFilter: 'track[0-9]+\\.example' } },
            { id: 4, condition: { regexFilter: 'cdn[0-9]+\\.example' } },
          ],
          errors: [],
        }),
      },
      // On Chromium the offscreen converter skips the regex check (see monkey-patch.js)
      offscreen: { closeDocument: () => {} },
      declarativeNetRequest: {
        isRegexSupported: async ({ regex }) =>
          regex.includes('ads') || regex.includes('track')
            ? { isSupported: false, reason: 'syntaxError' }
            : { isSupported: true },
      },
    };

    const result = await convert([]);

    assert.deepEqual(
      result.rules.map((rule) => rule.id),
      [1, 4],
    );
    assert.deepEqual(result.errors, [
      'Could not apply a custom filter as "ads[0-9]+\\.example" is a not supported regexp due to: syntaxError',
      'Could not apply a custom filter as "track[0-9]+\\.example" is a not supported regexp due to: syntaxError',
    ]);
  });
});
