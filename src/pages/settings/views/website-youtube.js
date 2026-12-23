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

import { html, store } from 'hybrids';

import Youtube, { YOUTUBE_DOMAIN } from '/store/youtube.js';

import { matchesDomain } from '/utils/domains.js';

export default {
  domain: '',
  youtube: store(Youtube),
  render: ({ domain, youtube }) => html`
    <template layout="contents">
      ${
        matchesDomain(domain, YOUTUBE_DOMAIN) &&
        store.ready(youtube) &&
        html`
          <div layout="column gap margin:bottom:3">
            <settings-toggle
              icon="play"
              value="${youtube.wall}"
              onchange="${html.set(youtube, 'wall')}"
              data-qa="toggle:youtube:wall"
            >
              Blocked video detection
              <span slot="description">
                Shows an option to open the video in a private window when YouTube blocks it.
              </span>
            </settings-toggle>
          </div>
        `
      }
    </template>
  `,
};
