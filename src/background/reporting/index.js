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

import { store } from 'hybrids';
import { setLogLevel, describeLoggers } from '@whotracksme/reporting/reporting';

import * as OptionsObserver from '/utils/options-observer.js';
import { isWebkit } from '/utils/browser-info.js';
import { compareVersions } from '/utils/config.js';

import ManagedConfig from '/store/managed-config.js';

import config from './config.js';
import communication from './communication.js';
import urlReporter from './url-reporter.js';
import webRequestReporter from './webrequest-reporter.js';

(async () => {
  try {
    const key = 'ghosteryReportingLoggerConfig';
    const { [key]: config } = (await chrome.storage.local.get(key)) || {};
    if (config) {
      for (const { level, prefix = '*' } of config) {
        setLogLevel(level, { prefix });
      }
    } else {
      setLogLevel('off');
    }
  } catch (e) {
    console.warn('Failed to apply logger overwrites', e);
  }
})();

// One-time cleanup for Safari, where the persisted scheduled jobs could
// exceed the chrome.storage.local quota. The job scheduler starts
// with a fresh state when the key is missing.
if (isWebkit()) {
  chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
    if (reason === 'update' && compareVersions(previousVersion, '10.6.7') < 0) {
      chrome.storage.local.remove('wtm::v1::reporting::scheduled_jobs').catch((e) => {
        console.warn('Failed to remove reporting scheduled jobs', e);
      });
    }
  });
}

const WTM_CONTENT_SCRIPT_ID = 'whotracksme';

// The content script sends a message on every mousedown, which the request
// reporter uses to recognize clicks. It is registered only while the request
// reporter runs, so clicks don't wake up the service worker for nothing.
async function updateContentScript(enabled) {
  const [registered] = await chrome.scripting.getRegisteredContentScripts({
    ids: [WTM_CONTENT_SCRIPT_ID],
  });

  if (enabled === !!registered) return;

  if (enabled) {
    await chrome.scripting.registerContentScripts([
      {
        id: WTM_CONTENT_SCRIPT_ID,
        js: ['/content_scripts/whotracksme.js'],
        matches: ['http://*/*', 'https://*/*'],
        runAt: 'document_start',
        persistAcrossSessions: true,
      },
    ]);
  } else {
    await chrome.scripting.unregisterContentScripts({ ids: [WTM_CONTENT_SCRIPT_ID] });
  }
}

OptionsObserver.addListener('terms', async function reporting(terms) {
  const enabled = terms && __CHROMIUM__ && !(await store.resolve(ManagedConfig)).disableOnboarding;

  if (enabled) {
    webRequestReporter?.init().catch((e) => {
      console.warn(
        'Failed to initialize request reporting. Leaving the module disabled and continue.',
        e,
      );
    });
    urlReporter.init().catch((e) => {
      console.warn(
        'Failed to initialize urlReporting. Leaving the module disabled and continue.',
        e,
      );
    });
  } else {
    try {
      urlReporter.unload();
      webRequestReporter?.unload();
    } catch (e) {
      console.error(e);
    }
  }

  await updateContentScript(enabled && !!webRequestReporter).catch((e) => {
    console.warn('Failed to update the WhoTracks.Me content script', e);
  });
});

// Debug tools
(globalThis.ghostery ??= {}).WTM = {
  communication,
  urlReporter,
  config,
  webRequestReporter,
  extensionStartedAt: new Date(),
  logging: {
    setLogLevel,
    describeLoggers,
  },
};
