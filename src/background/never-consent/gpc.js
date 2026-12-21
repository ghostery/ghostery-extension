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
import { ACTION_DISABLE_GPC } from '@ghostery/config';

import Config from '/store/config.js';
import Options, { getPausedDetails, isGloballyPaused, MODE_ZAP } from '/store/options.js';

import { addListener, isOptionEqual } from '/utils/options-observer.js';
import {
  GPC_RULE_ID,
  GPC_RULE_PRIORITY,
  ALL_RESOURCE_TYPES,
  getDynamicRulesByIds,
} from '/utils/dnr.js';
import Request from '/utils/request.js';

const GPC_CONTENT_SCRIPT_ID = 'gpc';

// Domains flagged in the remote config as broken when GPC is signaled
// https://github.com/ghostery/broken-page-reports
function getDisabledDomains(config) {
  return Object.keys(config.domains).filter((domain) =>
    config.hasAction(domain, ACTION_DISABLE_GPC),
  );
}

function shouldEnableGPC(options) {
  return (
    options.terms &&
    options.blockAnnoyances &&
    options.autoconsent.gpc &&
    !isGloballyPaused(options)
  );
}

// The header and the content script are updated together: when GPC is turned
// on or off, or the paused or zapped domains change. The background restarts
// often, so changes in the remote config apply on its next start.
function hasChanged(options, lastOptions) {
  return (
    !lastOptions ||
    shouldEnableGPC(options) !== shouldEnableGPC(lastOptions) ||
    options.mode !== lastOptions.mode ||
    !isOptionEqual(options.paused, lastOptions.paused) ||
    !isOptionEqual(options.zapped, lastOptions.zapped)
  );
}

// Zap mode signals GPC only on zapped domains (the zap rule removes
// the header elsewhere), and paused domains don't apply there
function getExcludedDomains(options, config) {
  return [
    ...new Set([
      ...(options.mode === MODE_ZAP ? [] : Object.keys(options.paused)),
      ...getDisabledDomains(config),
    ]),
  ];
}

// An invalid match pattern fails the registration, and domains can be
// IPv6 addresses, or wildcards from the managed config
function getMatchPatterns(domains) {
  return domains
    .filter((domain) => /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(domain))
    .flatMap((domain) => [`*://${domain}/*`, `*://*.${domain}/*`]);
}

// The remote config of the last update. The header on Firefox uses it too,
// so it follows config changes together with the content script.
let config = null;

// In addition to the Sec-GPC header, the GPC spec requires exposing
// `navigator.globalPrivacyControl` before the page's scripts run:
// https://w3c.github.io/gpc/#javascript-property-to-detect-preference
//
// The content script patches the DOM API in the MAIN world at document_start.
// At that point, it is too late to read the settings; thus, the script is
// registered (with persistAcrossSessions) while GPC is enabled and
// unregistered while it is disabled.
async function updateGPCContentScript(options, lastOptions) {
  const enabledNow = shouldEnableGPC(options);

  if (!hasChanged(options, lastOptions)) return;

  config = await store.resolve(Config);
  const matches =
    options.mode === MODE_ZAP
      ? getMatchPatterns(Object.keys(options.zapped))
      : ['http://*/*', 'https://*/*'];

  const registered =
    (
      await chrome.scripting.getRegisteredContentScripts({
        ids: [GPC_CONTENT_SCRIPT_ID],
      })
    ).length > 0;

  // Unregister first, as the excluded domains may have changed
  if (registered) {
    await chrome.scripting.unregisterContentScripts({
      ids: [GPC_CONTENT_SCRIPT_ID],
    });
  }

  if (enabledNow && matches.length) {
    await chrome.scripting.registerContentScripts([
      {
        id: GPC_CONTENT_SCRIPT_ID,
        js: ['/content_scripts/main-world/gpc.js'],
        matches,
        excludeMatches: getMatchPatterns(getExcludedDomains(options, config)),
        runAt: 'document_start',
        matchOriginAsFallback: true,
        allFrames: true,
        world: 'MAIN',
        persistAcrossSessions: true,
      },
    ]);

    console.log('[autoconsent] GPC content script has been registered');
  } else if (registered) {
    console.log('[autoconsent] GPC content script has been unregistered');
  }
}

addListener(updateGPCContentScript);

if (__CHROMIUM__) {
  async function updateGPCRule(options, lastOptions) {
    const enabledNow = shouldEnableGPC(options);

    if (!hasChanged(options, lastOptions)) return;

    // Disabled GPC: clear the GPC rule if it exists
    if (!enabledNow) {
      const existingRules = await getDynamicRulesByIds([GPC_RULE_ID]);
      if (existingRules.length) {
        await chrome.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: [GPC_RULE_ID],
        });
        console.log('[autoconsent] GPC rule has been removed');
      }

      // Return early, as no update is needed
      return;
    }

    const excludedDomains = getExcludedDomains(options, await store.resolve(Config));

    const existingRules = await getDynamicRulesByIds([GPC_RULE_ID]);
    if (existingRules.length) {
      const existingDomains = existingRules[0].condition.excludedInitiatorDomains || [];

      // The rule matches the expected configuration, so no update is needed
      if (
        existingDomains.length === excludedDomains.length &&
        existingDomains.every((d) => excludedDomains.includes(d))
      ) {
        return;
      }
    }

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [GPC_RULE_ID],
      addRules: [
        {
          id: GPC_RULE_ID,
          priority: GPC_RULE_PRIORITY,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [{ header: 'Sec-GPC', operation: 'set', value: '1' }],
          },
          condition: {
            ...(excludedDomains.length
              ? {
                  excludedInitiatorDomains: excludedDomains,
                  excludedRequestDomains: excludedDomains,
                }
              : {}),
            resourceTypes: ALL_RESOURCE_TYPES,
          },
        },
      ],
    });

    console.log('[autoconsent] GPC rule has been updated');
  }

  // Re-evaluate when Options change
  addListener(updateGPCRule);
}

if (__FIREFOX__) {
  chrome.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
      const options = store.get(Options);
      if (!store.ready(options) || !shouldEnableGPC(options)) {
        return;
      }

      const request = Request.fromRequestDetails(details);

      // Mirror DNR's `excludedInitiatorDomains` + `excludedRequestDomains`:
      // skip if either the initiator (page) or the request hostname is paused
      // or has the disable action set.
      for (const hostname of [request.sourceHostname, request.hostname]) {
        if (!hostname) continue;
        if (getPausedDetails(options, hostname)) return;
        if (config?.hasAction(hostname, ACTION_DISABLE_GPC)) return;
      }

      details.requestHeaders.push({ name: 'Sec-GPC', value: '1' });
      return { requestHeaders: details.requestHeaders };
    },
    { urls: ['http://*/*', 'https://*/*'] },
    ['blocking', 'requestHeaders'],
  );
}
