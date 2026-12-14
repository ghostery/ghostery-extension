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

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getStatus } from '../../src/utils/exceptions.js';

describe('getStatus', () => {
  const options = {
    exceptions: { tracker: { global: false, domains: ['example.com'] } },
  };

  it('should trust the tracker on the domain and its subdomains', () => {
    assert.deepEqual(getStatus(options, 'tracker', 'example.com'), { trusted: true });
    assert.deepEqual(getStatus(options, 'tracker', 'www.example.com'), { trusted: true });
  });

  it('should not trust the tracker on other domains ending with the same text', () => {
    assert.deepEqual(getStatus(options, 'tracker', 'notexample.com'), { trusted: false });
  });
});
