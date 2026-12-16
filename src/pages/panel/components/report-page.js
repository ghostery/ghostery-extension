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

import { html } from 'hybrids';

import { getCurrentTab } from '/utils/tabs.js';

import { showAlert } from './alert.js';

const REPORTED_URLS_KEY = 'reportedUrls';

async function sendReport(host) {
  host.pending = true;

  try {
    const tab = await getCurrentTab();
    const { origin, pathname } = new URL(tab.url);
    const url = `${origin}${pathname}`;

    const { [REPORTED_URLS_KEY]: reportedUrls = [] } =
      await chrome.storage.session.get(REPORTED_URLS_KEY);

    // Sends the report once per browser session, but always shows the thank you message
    if (!reportedUrls.includes(url)) {
      const error = await chrome.runtime.sendMessage({
        action: 'report-broken-page',
        tab,
        url,
        description: '',
      });

      if (error) throw new Error(error);

      await chrome.storage.session
        .set({ [REPORTED_URLS_KEY]: [...reportedUrls, url] })
        .catch((e) => console.error('[report-page] Failed to save the reported URL', e));
    }

    host.sent = true;
  } catch (e) {
    console.error('[report-page] Failed to send the report', e);

    showAlert(html`<panel-alert type="danger">Failed to send the report.</panel-alert>`);
  } finally {
    host.pending = false;
  }
}

export default {
  pending: false,
  // Keeps the thank you message until the panel is opened again
  sent: false,
  render: ({ pending, sent }) => html`
    <template layout="grid items:center padding:0.5:1:1 margin:top:-1">
      <div id="report" layout="area:1/2:1/2 row:wrap center gap:1:0" inert="${sent}">
        <ui-text type="body-s">Something wrong?</ui-text>
        <ui-action>
          <button onclick="${sendReport}" disabled="${pending}">
            <ui-text type="label-s" layout="row inline items:center gap:0.5">
              Report this page to Ghostery
              <ui-icon name="chevron-right" layout="size:1.5"></ui-icon>
            </ui-text>
          </button>
        </ui-action>
      </div>
      ${
        sent &&
        html`
          <ui-text id="thanks" type="body-s" layout="area:1/2:1/2 block:center">
            Thank you! Report sent. We're looking into it.
          </ui-text>
        `
      }
    </template>
  `.css`
    #report {
      transition: opacity 0.2s;
    }

    #report[inert] {
      opacity: 0;
    }

    #thanks {
      animation: fade-in 0.2s 0.2s both;
    }

    @keyframes fade-in {
      from {
        opacity: 0;
      }
    }
  `,
};
