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
import { convertWithAdguard } from '@ghostery/urlfilter2dnr';

const DOCUMENT_PATH = 'pages/dnr-converter/index.html';

export default async function convert(filters) {
  let result;

  try {
    if (chrome.offscreen) {
      await setupOffscreenDocument();

      result = await chrome.runtime.sendMessage({
        action: 'dnr-converter:convert',
        filters,
      });
    } else {
      result = await convertWithAdguard(filters, {
        resourcesPath: '/rule_resources/redirects',
      });

      result.errors = result.errors.map((e) => `DNR - ${e.message || e}`);
    }
  } catch (e) {
    return { errors: [e.message], rules: [] };
  } finally {
    if (chrome.offscreen) closeOffscreenDocument();
  }

  // One unsupported regex fails the whole DNR update, so every regex is checked.
  // A redirect with `regexSubstitution` needs capturing groups, which compile larger.
  const rules = [];
  for (const rule of result.rules) {
    if (rule.condition.regexFilter) {
      const { isSupported, reason } = await chrome.declarativeNetRequest.isRegexSupported({
        regex: rule.condition.regexFilter,
        requireCapturing: !!rule.action.redirect?.regexSubstitution,
      });

      if (!isSupported) {
        result.errors.push(
          `Could not apply a custom filter as "${rule.condition.regexFilter}" is a not supported regexp due to: ${reason}`,
        );
        continue;
      }
    }

    rules.push(rule);
  }

  return { ...result, rules };
}

let offscreenTimeout = null;
function closeOffscreenDocument() {
  if (offscreenTimeout) {
    clearTimeout(offscreenTimeout);
  }

  offscreenTimeout = setTimeout(() => {
    chrome.offscreen.closeDocument();
    offscreenTimeout = null;
  }, 1000);
}

async function setupOffscreenDocument() {
  if (offscreenTimeout) clearTimeout(offscreenTimeout);

  const offscreenUrl = chrome.runtime.getURL(DOCUMENT_PATH);
  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [offscreenUrl],
  });

  if (!existingContexts.length) {
    await chrome.offscreen.createDocument({
      url: DOCUMENT_PATH,
      reasons: [chrome.offscreen.Reason.IFRAME_SCRIPTING],
      justification: 'Convert network filters to DeclarativeNetRequest format.',
    });
  }
}
