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

import { mount, html, store } from 'hybrids';

import '/ui/index.js';
import { findParentDomain } from '/utils/domains.js';
import { getTabUrl, setupNotificationPage } from '/utils/notifications.js';
import Options from '/store/options.js';

const close = setupNotificationPage(390);

async function resume() {
  const { hostname } = new URL(await getTabUrl());
  const options = await store.resolve(Options);
  const domain = findParentDomain(options.paused, hostname);

  if (options.paused[domain]?.assist) {
    await store.set(Options, {
      paused: { [domain]: null },
    });
  }

  close({ reload: true });
}

mount(document.body, {
  render: () => html`
    <template layout="block overflow">
      <ui-notification icon="protection-l">
        <div layout="column gap">
          <ui-text type="label-m">
            Ghostery users report that ad blockers are no longer breaking this site. Ghostery will
            be re-enabled.
          </ui-text>
          <ui-text type="body-s"> Tracker & ad blocking will be active on this page. </ui-text>
        </div>
        <div layout="row gap" layout="width::10">
          <ui-button type="success" onclick="${resume}" data-qa="button:dismiss">
            <button>OK</button>
          </ui-button>
        </div>
      </ui-notification>
    </template>
  `,
});
