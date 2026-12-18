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

function shouldEnableGPC(options) {
  return (
    options.terms &&
    options.blockAnnoyances &&
    options.autoconsent.gpc &&
    !isGloballyPaused(options)
  );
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
// registered (with persistAcrossSessions) for the same domains as the header.
//
// Both are updated when GPC is turned on or off, or the paused or zapped
// domains change. The background restarts often, so changes in the remote
// config apply on its next start.
addListener(async function gpc(options, lastOptions) {
  const enabled = shouldEnableGPC(options);

  if (
    lastOptions &&
    enabled === shouldEnableGPC(lastOptions) &&
    options.mode === lastOptions.mode &&
    isOptionEqual(options.paused, lastOptions.paused) &&
    isOptionEqual(options.zapped, lastOptions.zapped)
  ) {
    return;
  }

  // Domains flagged in the remote config as broken when GPC is signaled
  // https://github.com/ghostery/broken-page-reports
  config = await store.resolve(Config);
  const disabledDomains = Object.keys(config.domains).filter((domain) =>
    config.hasAction(domain, ACTION_DISABLE_GPC),
  );

  // Zap mode signals GPC only on zapped domains (the zap rule removes
  // the header elsewhere), and paused domains don't apply there
  const zapMode = options.mode === MODE_ZAP;
  const excludedDomains = [
    ...new Set([...(zapMode ? [] : Object.keys(options.paused)), ...disabledDomains]),
  ].sort();
  const matches = zapMode
    ? getMatchPatterns(Object.keys(options.zapped))
    : ['http://*/*', 'https://*/*'];

  const [script] = await chrome.scripting.getRegisteredContentScripts({
    ids: [GPC_CONTENT_SCRIPT_ID],
  });
  if (script) {
    await chrome.scripting.unregisterContentScripts({ ids: [GPC_CONTENT_SCRIPT_ID] });
  }

  if (enabled && matches.length) {
    await chrome.scripting.registerContentScripts([
      {
        id: GPC_CONTENT_SCRIPT_ID,
        js: ['/content_scripts/main-world/gpc.js'],
        matches,
        excludeMatches: getMatchPatterns(excludedDomains),
        runAt: 'document_start',
        matchOriginAsFallback: true,
        allFrames: true,
        world: 'MAIN',
        persistAcrossSessions: true,
      },
    ]);
  }

  // Firefox sets the header in the webRequest listener below
  if (__CHROMIUM__) {
    const [rule] = await getDynamicRulesByIds([GPC_RULE_ID]);
    const ruleDomains = rule ? (rule.condition.excludedInitiatorDomains ?? []).sort() : null;

    // The rule persists across restarts, so it is updated only if it differs
    if (JSON.stringify(ruleDomains) !== JSON.stringify(enabled ? excludedDomains : null)) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [GPC_RULE_ID],
        addRules: enabled
          ? [
              {
                id: GPC_RULE_ID,
                priority: GPC_RULE_PRIORITY,
                action: {
                  type: 'modifyHeaders',
                  requestHeaders: [{ header: 'Sec-GPC', operation: 'set', value: '1' }],
                },
                condition: {
                  ...(excludedDomains.length && {
                    excludedInitiatorDomains: excludedDomains,
                    excludedRequestDomains: excludedDomains,
                  }),
                  resourceTypes: ALL_RESOURCE_TYPES,
                },
              },
            ]
          : [],
      });
    }
  }

  console.log(`[autoconsent] GPC has been ${enabled ? 'updated' : 'disabled'}`);
});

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
