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

import { getOS, isSafari } from '/utils/browser-info.js';

// The monochrome icon matches the system theme color, which only macOS has
export function isMonochromeIconSupported() {
  return isSafari() && getOS() === 'mac';
}
