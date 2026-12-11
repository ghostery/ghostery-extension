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

import { getPausedDetails } from '/store/options.js';

import { isUserScriptsSupported } from '/utils/user-scripts.js';

// unregisterAll() drops every registration, or with options only the ones of paused hostnames
function shouldUnregister(options, hostname) {
  return !options || getPausedDetails(options, hostname);
}

const firefoxRegistry = (() => {
  const map = new Map();
  return {
    async register(hostname, scriptletsByWorld) {
      if (this.isRegistered(hostname)) return;

      // Reserve synchronously so a concurrent onCommitted register() returns early
      // instead of registering the hostname again and injecting twice.
      const registered = [];
      map.set(hostname, registered);

      try {
        for (const [world, code] of Object.entries(scriptletsByWorld)) {
          if (!code) continue;

          registered.push(
            await browser.contentScripts.register({
              js: [{ code }],
              allFrames: true,
              // Subdomain frames register their own scriptlets, so match only this exact hostname.
              matches: [`https://${hostname}/*`, `http://${hostname}/*`],
              matchAboutBlank: true,
              matchOriginAsFallback: true,
              runAt: 'document_start',
              world,
            }),
          );
        }
      } catch (e) {
        console.warn(e);
        this.unregister(hostname);
      }
    },
    isRegistered(hostname) {
      return map.has(hostname);
    },
    unregister(hostname) {
      for (const contentScript of map.get(hostname) ?? []) {
        contentScript.unregister();
      }
      map.delete(hostname);
    },
    unregisterAll(options) {
      for (const hostname of map.keys()) {
        if (shouldUnregister(options, hostname)) this.unregister(hostname);
      }
    },
  };
})();

// Registrations persist across service-worker restarts, so register() upserts by a stable id
// and unregisterAll() queries the browser to purge them (the map is empty after a restart).
const USER_SCRIPTS_NAMESPACE = 'ghostery-scriptlet';

function userScriptId(hostname, world) {
  return `${USER_SCRIPTS_NAMESPACE}:${world}:${hostname}`;
}

// The hostname of a userScriptId(), or undefined for an id of another user script
function userScriptHostname(id) {
  for (const world of ['MAIN', 'ISOLATED']) {
    const prefix = userScriptId('', world);
    if (id.startsWith(prefix)) return id.slice(prefix.length);
  }
}

// __CHROMIUM__ guard so chrome.userScripts is tree-shaken from the Firefox build.
const chromiumRegistry =
  __CHROMIUM__ &&
  (() => {
    if (!isUserScriptsSupported()) return null;

    const registered = new Set();
    return {
      async register(hostname, scriptletsByWorld) {
        if (this.isRegistered(hostname)) return;

        // Reserve synchronously so a concurrent register() returns early.
        registered.add(hostname);

        const jobs = [];
        for (const [world, code] of Object.entries(scriptletsByWorld)) {
          const id = userScriptId(hostname, world);

          // A world with no code may still hold a registration from the previous engine.
          if (!code) {
            jobs.push(chrome.userScripts.unregister({ ids: [id] }).catch(() => {}));
            continue;
          }

          const script = {
            id,
            js: [{ code }],
            allFrames: true,
            matches: [`https://${hostname}/*`, `http://${hostname}/*`],
            runAt: 'document_start',
            world: world === 'ISOLATED' ? 'USER_SCRIPT' : world,
          };

          jobs.push(
            chrome.userScripts
              .register([script])
              .catch(() => chrome.userScripts.update([script]))
              // On failure, release the reservation so the next navigation retries.
              .catch((e) => {
                console.warn(e);
                this.unregister(hostname);
              }),
          );
        }

        await Promise.all(jobs);
      },
      isRegistered(hostname) {
        return registered.has(hostname);
      },
      unregister(hostname) {
        registered.delete(hostname);
        // Batch unregister rejects unless every id exists, so each world gets its own call.
        for (const world of ['MAIN', 'ISOLATED']) {
          chrome.userScripts.unregister({ ids: [userScriptId(hostname, world)] }).catch(() => {});
        }
      },
      unregisterAll(options) {
        for (const hostname of registered) {
          if (shouldUnregister(options, hostname)) registered.delete(hostname);
        }

        chrome.userScripts.getScripts().then((scripts) => {
          for (const { id } of scripts) {
            const hostname = userScriptHostname(id);

            // A hostname re-registered while getScripts was in flight already carries fresh
            // code; purging it would leave isRegistered() true with no registration behind it.
            if (!hostname || registered.has(hostname) || !shouldUnregister(options, hostname)) {
              continue;
            }

            // An id removed since the snapshot would reject a batch call and keep the rest alive.
            chrome.userScripts.unregister({ ids: [id] }).catch(() => {});
          }
        }, console.warn);
      },
    };
  })();

// browser.contentScripts (Firefox) and chrome.userScripts (Chromium) fill the same role;
// the rest of the adblocker treats whichever one this resolves to as "content scripts".
// Without user scripts allowed on Chromium it is null, and scriptlets are injected per document.
export const contentScriptsRegistry = __FIREFOX__ ? firefoxRegistry : chromiumRegistry;
