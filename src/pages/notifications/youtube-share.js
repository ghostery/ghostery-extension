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

import { mount, html, msg } from 'hybrids';
import '/ui/index.js';

import * as notifications from '/utils/notifications.js';
import { YOUTUBE_AD_BLOCKER_PAGE_URL } from '/utils/urls.js';
import { isMobile } from '/utils/browser-info.js';

import illustrationUrl from './assets/youtube-share.svg';

const close = notifications.setupNotificationPage(375);

const SHARE_DATA = { url: YOUTUBE_AD_BLOCKER_PAGE_URL };

// The networks build the post from the landing page (its title and image)
const SOCIAL_URLS = {
  facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(SHARE_DATA.url)}`,
  x: `https://x.com/intent/post?url=${encodeURIComponent(SHARE_DATA.url)}`,
  linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(SHARE_DATA.url)}`,
};

const EMAIL_BODY = msg`Hi,<br><br>I watch YouTube without ads thanks to Ghostery. It's free and takes a minute to set up:<br>${SHARE_DATA.url} | Email sharing Ghostery with a link, <br> is a line break`;

// msg collapses real line breaks, and mailto bodies need CRLF ones (RFC 6068)
const EMAIL_URL = `mailto:?subject=${encodeURIComponent(msg`YouTube without ads | Subject of an email sharing Ghostery`)}&body=${encodeURIComponent(EMAIL_BODY.replaceAll('<br>', '\r\n'))}`;

async function share(host) {
  try {
    await navigator.share(SHARE_DATA);
    close();
  } catch (e) {
    // AbortError means that the user dismissed the share dialog
    if (e.name !== 'AbortError') host.actions = true;
  }
}

let copiedTimeout = null;

async function copyLink(host) {
  await navigator.clipboard.writeText(SHARE_DATA.url);

  // Show the success state for a moment
  host.copied = true;

  clearTimeout(copiedTimeout);
  copiedTimeout = setTimeout(() => {
    host.copied = false;
  }, 2000);
}

mount(document.body, {
  // The Web Share API is used only on mobile, otherwise the share options are shown instantly
  actions: !(isMobile() && navigator.canShare?.(SHARE_DATA)),
  copied: false,
  render: ({ actions, copied }) => html`
    <template layout="block overflow">
      <ui-notification-dialog img="${illustrationUrl}" onclose="${close}">
        <span slot="title">500 YouTube visits, zero ads</span>
        <div layout="column self:center gap:0.5 width:::280px">
          <ui-text type="label-l" layout="block:center">
            Know someone who loves YouTube as much as you do?
          </ui-text>
          <ui-text type="body-m" color="secondary" layout="block:center" balance>
            Share the Ghostery experience: clean, ad-free, uninterrupted.
          </ui-text>
        </div>
        ${
          actions
            ? html`
                <div layout="grid:2 gap padding:0:3.5">
                  <ui-button type="outline" onclick="${copyLink}" layout="height:6">
                    <button>
                      ${
                        copied
                          ? html`<ui-icon name="check" layout="size:2"></ui-icon> Link copied`
                          : html`<ui-icon name="external-link" layout="size:2"></ui-icon> Copy link`
                      }
                    </button>
                  </ui-button>
                  <ui-button type="outline" layout="height:6">
                    <a href="${EMAIL_URL}" target="_blank">
                      <ui-icon name="mail" layout="size:2"></ui-icon> Send email
                    </a>
                  </ui-button>
                </div>
                <ui-notification-dialog-footer layout="grid:3 gap:2 margin:1:-1.5:-1.5 padding:2:5">
                  <ui-button-social
                    name="facebook"
                    url="${SOCIAL_URLS.facebook}"
                  ></ui-button-social>
                  <ui-button-social name="x" url="${SOCIAL_URLS.x}"></ui-button-social>
                  <ui-button-social
                    name="linkedin"
                    url="${SOCIAL_URLS.linkedin}"
                  ></ui-button-social>
                </ui-notification-dialog-footer>
              `
            : html`
                <ui-button type="primary" onclick="${share}" layout="self:center margin:bottom:1.5">
                  <button layout="padding:0:3">Share Ghostery</button>
                </ui-button>
              `
        }
      </ui-notification-dialog>
    </template>
  `,
});
