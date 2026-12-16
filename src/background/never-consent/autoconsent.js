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

import { evalSnippets, filterCompactRules } from '@duckduckgo/autoconsent';
import compactRules from '@duckduckgo/autoconsent/rules/compact-rules.json';
import { ACTION_DISABLE_AUTOCONSENT, FLAG_NEVER_CONSENT_HEURISTICS } from '@ghostery/config';

import { store } from 'hybrids';

import Options, { getPausedDetails } from '/store/options.js';
import Config from '/store/config.js';
import Resources from '/store/resources.js';
import FilteringDebug from '/store/filtering-debug.js';
import TabStats from '/store/tab-stats.js';
import { parseWithCache } from '/utils/request.js';

// Maps the user's automatic action to autoconsent's heuristic level
const HEURISTIC_MODES = {
  optOut: 'reject',
  // Opt in is not yet implemented for heuristic popups, as the library throws
  // https://github.com/duckduckgo/autoconsent/blob/main/lib/cmps/base.ts#L489-L491
  optIn: 'off',
};

async function initialize(msg, sender) {
  const [options, config, debug] = await Promise.all([
    store.resolve(Options),
    store.resolve(Config),
    store.resolve(FilteringDebug),
  ]);

  if (!debug.autoconsent) return;

  if (options.terms && options.blockAnnoyances) {
    const { tab, frameId } = sender;

    const senderUrl = sender.url || `${sender.origin}/`;
    const hostname = senderUrl ? parseWithCache(senderUrl).hostname : '';

    if (
      getPausedDetails(options, hostname) ||
      config.hasAction(hostname, ACTION_DISABLE_AUTOCONSENT)
    ) {
      return;
    }

    // Checking the tab hostname to cover iframes of a paused site,
    // like consent popups served from a third-party domain
    if (frameId !== 0) {
      const { hostname: tabHostname } = await store.resolve(TabStats, tab.id);
      if (tabHostname && getPausedDetails(options, tabHostname)) return;
    }

    const compact = filterCompactRules(compactRules, {
      url: senderUrl,
      mainFrame: frameId === 0,
    });

    try {
      chrome.tabs.sendMessage(
        tab.id,
        {
          action: 'autoconsent',
          type: 'initResp',
          rules: { compact },
          config: {
            autoAction: options.autoconsent.autoAction,
            enableCosmeticRules: false,
            // Heuristic fallback for popups not covered by rules. 'reject' only
            // clicks reject buttons; 'tier2' also clicks acknowledge/accept.
            heuristicMode: HEURISTIC_MODES[options.autoconsent.autoAction] || 'off',
            // Hit test also checks in-flow content, which can match non-consent
            // UI, like "Reject all" links (duckduckgo/autoconsent#2543)
            enableHeuristicHitTest: config.hasFlag(FLAG_NEVER_CONSENT_HEURISTICS),
            enablePopupMutationObserver: true,
          },
        },
        { frameId },
      );
    } catch {
      // The error is thrown when the tab is not ready to receive messages,
      // like it is closed before the message is sent
    }
  }
}

async function evalCode(snippetId, id, tabId, frameId) {
  const [result] = await chrome.scripting.executeScript({
    target: {
      tabId,
      frameIds: [frameId],
    },
    world: chrome.scripting.ExecutionWorld?.MAIN ?? (__FIREFOX__ ? undefined : 'MAIN'),
    func: evalSnippets[snippetId],
  });

  await chrome.tabs.sendMessage(
    tabId,
    {
      action: 'autoconsent',
      id,
      type: 'evalResp',
      result: result.result,
    },
    {
      frameId,
    },
  );
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.action !== 'autoconsent') return;
  if (!sender.tab) return;

  const frameId = sender.frameId;

  switch (msg.type) {
    case 'init':
      return initialize(msg, sender);
    case 'eval':
      return evalCode(msg.snippetId, msg.id, sender.tab.id, frameId);
    case 'optInResult':
    case 'optOutResult': {
      if (msg.result === true) {
        const { domain } = parseWithCache(sender.url);
        if (domain) {
          store.set(Resources, { autoconsent: { [domain]: Date.now() } });
        }
      }
      break;
    }
    default:
      break;
  }
});
