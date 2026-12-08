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

import facebookLogoUrl from '../assets/social-facebook.svg';
import xLogoUrl from '../assets/social-x.svg';
import linkedinLogoUrl from '../assets/social-linkedin.svg';

// Brand names are not translated
const NETWORKS = {
  facebook: { label: 'Facebook', logoUrl: facebookLogoUrl },
  x: { label: 'X', logoUrl: xLogoUrl },
  linkedin: { label: 'LinkedIn', logoUrl: linkedinLogoUrl },
};

export default {
  name: '',
  url: '',
  render: ({ name, url }) => {
    const network = NETWORKS[name];

    return html`
      <template layout="block">
        ${
          network &&
          html`
            <ui-action>
              <a href="${url}" target="_blank" layout="column items:center gap width:full">
                <div id="logo" layout="row center size:6.25">
                  <img src="${network.logoUrl}" width="20" height="20" alt="" />
                </div>
                <ui-text type="label-s">${network.label}</ui-text>
              </a>
            </ui-action>
          `
        }
      </template>
    `.css`
      #logo {
        box-sizing: border-box;
        border: 1px solid var(--border-primary);
        border-radius: 50%;
        background: var(--background-primary);
      }
    `;
  },
};
