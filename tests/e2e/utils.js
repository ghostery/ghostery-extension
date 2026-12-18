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

import { browser, expect, $ } from '@wdio/globals';

export const PAGE_PORT = 6789;
export const PAGE_DOMAIN = `page.localhost`;
export const SUBPAGE_DOMAIN = `subpage.localhost`;
export const REDIRECT_PAGE_DOMAIN = `redirect.localhost`;
export const PAGE_URL = `http://${PAGE_DOMAIN}:${PAGE_PORT}/`;
export const SUBPAGE_URL = `http://${SUBPAGE_DOMAIN}:${PAGE_PORT}/`;
export const REDIRECT_PAGE_URL = `http://${REDIRECT_PAGE_DOMAIN}:${PAGE_PORT}/`;

export const ADBLOCKING_GLOBAL_SELECTOR = 'ad-slot';
export const ADBLOCKING_URL_SELECTOR = '[data-ad-name]';

export const TRACKER_IDS = ['facebook_connect', 'pinterest_conversion_tracker'];

// @wdio/mocha-framework reloads spec files with a cache-busting query string,
// so each spec file's copy of this module is a separate instance from the one
// wdio.conf.js imports. Store this on `globalThis` so every copy shares it.
const BASE_URL_KEY = Symbol.for('ghostery.e2e.baseUrl');
export function setExtensionBaseUrl(url) {
  globalThis[BASE_URL_KEY] = url;
}

export function getExtensionPageURL(page, file = 'index.html') {
  const baseUrl = globalThis[BASE_URL_KEY];
  if (!baseUrl) {
    throw new Error('Base URL is not set');
  }

  return `${baseUrl}/${page}/${file}`;
}

export function getExtensionElement(id, query) {
  return $(`>>>[data-qa="${id}"]` + (query ? ` ${query}` : ''));
}

// Real pages can be unavailable for a while on CI, longer than the retries
// of a whole test take, so loading them is retried with a delay
const EXTERNAL_URL_ATTEMPTS = 3;
const EXTERNAL_URL_RETRY_DELAY = 5000;

// `browser.url()` always loads the page in the first tab, so a browsing context
// returned by `browser.newWindow()` can be passed to load it there instead
export async function openExternalURL(url, context) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await (context ? context.navigate(url) : browser.url(url));
    } catch (e) {
      if (attempt === EXTERNAL_URL_ATTEMPTS) throw e;

      console.warn(
        `[retry] ${url} did not load (attempt ${attempt} of ${EXTERNAL_URL_ATTEMPTS}) - ${e.message}`,
      );
      await browser.pause(EXTERNAL_URL_RETRY_DELAY);
    }
  }
}

// wdio's own `element.scrollIntoView()` relies on html/body overscroll, which our
// views don't use, so run the native DOM method in the browser context instead.
export async function scrollIntoView(el, options = { block: 'center' }) {
  await browser.execute((element, opts) => element.scrollIntoView(opts), el, options);
}

async function sendRawMessage(msg) {
  if ((await browser.getUrl()).startsWith('http')) {
    throw new Error('Message can only be sent from the extension context');
  }

  // Wait for a short time to ensure that the background process is ready
  // to receive messages after the extension page is loaded or reloaded.
  await browser.pause(100);

  return browser.execute(async function (msg) {
    const api = window.chrome || window.browser;

    // Storage calls run in order, so this resolves after the writes started by the page
    // (e.g. by a clicked toggle), and after they notify the background about the update
    await api.storage.local.get('options');

    console.log('[e2e] Sending message to background:', msg);
    const result = await api.runtime.sendMessage(JSON.parse(msg));
    console.log('[e2e] Received response from background:', result);
    return result;
  }, JSON.stringify(msg));
}

export async function sendMessage(msg) {
  const result = await sendRawMessage(msg);
  if (result !== 'done') {
    throw new Error(`Background tasks did not respond with "done": ${result}`);
  }
}

export async function waitForIdleBackgroundTasks() {
  await sendMessage({ action: 'e2e:idle' });
}

// Settings dialogs close only after saving the change, so leaving the page
// before that could drop it - wait until the dialog is gone
export async function confirmDialog(id) {
  const button = getExtensionElement(id);
  await button.click();

  await expect(button).not.toExist();
  await waitForIdleBackgroundTasks();
}

export async function reloadExtension() {
  if (browser.isChromium) {
    await browser.url('chrome://extensions');

    const reloadButton = await $('>>>#dev-reload-button');
    await reloadButton.click();

    // After clicking reload, the extension toggle loses its checked state
    // and regains it once the extension is fully reloaded.
    const enableToggle = await $('>>>#enableToggle');

    await browser.waitUntil(async () => !(await enableToggle.getProperty('checked')), {
      timeout: 5000,
      timeoutMsg: 'Extension did not start reloading',
    });

    await browser.waitUntil(async () => await enableToggle.getProperty('checked'), {
      timeout: 10000,
      timeoutMsg: 'Extension did not finish reloading in chrome://extensions',
    });
  } else if (browser.isFirefox) {
    await browser.url('about:debugging#/runtime/this-firefox');

    const reloadButton = await $('.qa-temporary-extension-reload-button');
    await reloadButton.click();

    await expect($('.extension-backgroundscript__status')).toHaveElementClass(
      expect.stringContaining('extension-backgroundscript__status--stopped'),
      { wait: 5000 },
    );

    // Wait until the background script status shows it is running again
    await expect($('.extension-backgroundscript__status')).toHaveElementClass(
      expect.stringContaining('extension-backgroundscript__status--running'),
      { wait: 10000 },
    );
  }

  await browser.url('ghostery:panel');
  await waitForIdleBackgroundTasks();
}

// Custom filter updates reach the engine asynchronously; reload PAGE_URL until `check` passes.
export function reloadUntilActive(check, timeoutMsg = 'scriptlet never became active') {
  return browser.waitUntil(
    async () => {
      await browser.url(PAGE_URL);
      await browser.pause(300);
      return check();
    },
    { timeout: 20000, interval: 500, timeoutMsg },
  );
}

export async function isUserScriptsPathActive() {
  await browser.url('ghostery:panel');
  return sendRawMessage({ action: 'e2e:userScriptsActive' });
}

export async function getUserScriptsRegistrations() {
  return sendRawMessage({ action: 'e2e:userScriptsRegistrations' });
}

// Chrome gates chrome.userScripts behind the per-extension "Allow user scripts" toggle.
export async function setUserScriptsAllowed(value) {
  const extensionId = new URL(globalThis[BASE_URL_KEY]).hostname;
  await browser.url(`chrome://extensions/?id=${extensionId}`);

  // Switching the toggle reloads the extension, so it is skipped when it is already set.
  // Specs set the state they need, and leave it, so the next spec can reuse it
  const toggle = await $('>>>#allow-user-scripts');
  if ((await toggle.getProperty('checked')) === value) return;

  // The toggle sits outside of the viewport in chrome://extensions, so a native
  // click is rejected. `#allow-user-scripts` is an `extensions-toggle-row`,
  // which reacts only to a click on the `cr-toggle` inside its shadow root.
  await scrollIntoView(toggle);
  await browser.execute((el) => (el.shadowRoot?.querySelector('cr-toggle') || el).click(), toggle);

  await browser.waitUntil(async () => (await toggle.getProperty('checked')) === value, {
    timeout: 5000,
    timeoutMsg: `"Allow user scripts" toggle did not turn ${value ? 'on' : 'off'}`,
  });

  // The service worker picks up the toggle change only on a fresh start.
  await reloadExtension();
}

export async function setToggle(name, value) {
  const toggle = await getExtensionElement(`toggle:${name}`);

  if ((await toggle.getProperty('value')) !== value) {
    await scrollIntoView(toggle);

    const desc = await toggle.$('span');

    if (await desc.isExisting()) {
      await desc.click();
    } else {
      await toggle.click();
    }

    // Allow background process to update the settings
    await waitForIdleBackgroundTasks();
  }

  await expect(toggle).toHaveElementProperty('value', value);
}

export async function setPrivacyToggle(name, value) {
  await browser.url('ghostery:settings');

  await setToggle(name, value);
}

export async function setAdditionalFiltersToggle(name, value) {
  await browser.url('ghostery:settings');
  await getExtensionElement('button:additional-filters').click();

  await setToggle(name, value);
}

export async function setWhoTracksMeToggle(name, value) {
  await browser.url('ghostery:settings');
  await getExtensionElement('button:whotracksme').click();

  await setToggle(name, value);
}

export async function expectAdsBlocked(context = browser) {
  const adSlot = await context.$(ADBLOCKING_GLOBAL_SELECTOR);
  const dataAd = await context.$(ADBLOCKING_URL_SELECTOR);

  await expect(adSlot).toExist();
  await expect(dataAd).toExist();

  await expect(adSlot).not.toBeDisplayed();
  await expect(dataAd).not.toBeDisplayed();
}

// Checks both GPC signals on the current page: the `Sec-GPC` request header,
// echoed back by the test server, and `navigator.globalPrivacyControl`
export async function expectGPC(enabled) {
  const { header, value } = await browser.execute(async () => {
    const response = await fetch('/headers', { cache: 'no-store' });
    const headers = await response.json();

    return { header: headers['sec-gpc'] ?? null, value: !!navigator.globalPrivacyControl };
  });

  expect(header).toBe(enabled ? '1' : null);
  expect(value).toBe(enabled);
}

// The save button shows "..." until the background responds, and stays disabled
// for a while after that only to display the result, so it is not waited for
export async function saveCustomFilters() {
  const saveButton = await getExtensionElement('button:custom-filters:save');
  await saveButton.click();

  await expect(saveButton).toHaveElementProperty('disabled', true);
  await browser.waitUntil(
    async () => (await saveButton.getProperty('textContent')).trim() !== '...',
    { timeout: 15000, timeoutMsg: 'Custom filters were not saved' },
  );

  await waitForIdleBackgroundTasks();
}

export async function setCustomFilters(filters) {
  await setAdditionalFiltersToggle('custom-filters', true);

  const checkbox = await getExtensionElement('checkbox:custom-filters:trusted-scriptlets');

  if (!(await checkbox.getProperty('checked'))) {
    await checkbox.click();
    await expect(checkbox).toHaveElementProperty('checked', true);
  }

  // Clearing via setValue('') emits no input event, so an empty save would re-save the old filters.
  const input = await getExtensionElement('input:custom-filters');
  await browser.execute(
    (el, value) => {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    input,
    filters.join('\n'),
  );

  await saveCustomFilters();
}

// It only resets the state for the next specs, so it skips the settings page
export async function clearCustomFilters() {
  await browser.url('ghostery:panel');

  await sendMessage({ action: 'e2e:clearCustomFilters' });
  await waitForIdleBackgroundTasks();
}

// WebdriverIO v10 does not switch the session into frames - commands run on
// the browsing context returned for the frame of the current top-level page.
export async function getFrame(target) {
  const handle = await browser.getWindowHandle();
  const page = (await browser.browsingContexts()).find((context) => context.contextId === handle);

  const iframe = await (typeof target === 'string' ? $(target) : target);
  await iframe.waitForExist();

  // `page.frame()` takes the window of the frame from `execute()`, which reads every
  // property of a window from another realm - in Firefox 162+, `pushManager` of
  // about:blank and srcdoc windows throws. WebDriver BiDi returns it as a reference.
  const { result } = await browser.scriptCallFunction({
    functionDeclaration: '(iframe) => iframe.contentWindow',
    arguments: [{ sharedId: iframe.elementId }],
    target: { context: handle },
    awaitPromise: false,
  });

  return page.frame({ id: result.value.context });
}

export async function setCookieInBrowserContext(url, name, value = '') {
  await browser.url(url);

  await browser.execute(
    function (name, value) {
      document.cookie = `${name}=${value}`;
    },
    name,
    value,
  );
}

function getNotificationIframe(id) {
  return $(`>>>iframe#ghostery-notification-iframe[src*="notifications/${id}.html"]`);
}

export async function expectPageNotification(url, notificationId) {
  await browser.url(url);

  await browser.waitUntil(async () => await getNotificationIframe(notificationId).isExisting(), {
    timeout: 5000,
    timeoutMsg: `Notification iframe for ${notificationId} did not appear on ${url}`,
  });
}

export async function expectNoPageNotification(url, notificationId) {
  await browser.url(url);

  await browser.waitUntil(async () => !(await getNotificationIframe(notificationId).isExisting()), {
    timeout: 5000,
    timeoutMsg: `Notification iframe for ${notificationId} appeared on ${url}`,
  });
}

export async function dismissPageNotification(page, id, action = 'button:dismiss') {
  await expectPageNotification(page, id);
  const frame = await getFrame(getNotificationIframe(id));

  // FYI: Firefox has a bug where clicking a button in an iframe
  // that is inside a Shadow DOM does not work by using `el.click()`,
  // but works when using `execute()` to click the button.
  // For the consistency and to avoid switching between different
  // methods of clicking, we use `execute()` in both browsers.
  if (action === 'dialog:close') {
    await frame.execute(function () {
      const dialog = document.querySelector('ui-notification-dialog');
      dialog.shadowRoot.querySelector('button').click();
    });
  } else {
    await browser.waitUntil(async () => await frame.$(`[data-qa="${action}"]`).isExisting(), {
      timeout: 5000,
      timeoutMsg: `Dismiss button for ${id} notification did not appear`,
    });

    await frame.execute(function (action) {
      document.querySelector(`[data-qa="${action}"]`).click();
    }, action);
  }

  // Allow to complete the dismiss action in the background process and remove the iframe
  await browser.pause(1000);

  await browser.waitUntil(async () => !(await getNotificationIframe(id).isExisting()), {
    timeout: 5000,
    timeoutMsg: `Notification iframe for ${id} still exists after dismissing`,
  });
}

async function dismissNotifications() {
  // The "pin-it" notification is only available in Chromium-based browsers
  // and it is displayed just after enabling the extension on the first visited page.
  if (browser.isChromium) {
    await dismissPageNotification(PAGE_URL, 'pin-it', 'dialog:close');
  }

  // The "review" notification is displayed after 30 days of usage,
  // but in debug mode it is shown immediately. As the code in background
  // runs after the "pin-it" notification, it will be shown after it.
  await dismissPageNotification(PAGE_URL, 'review', 'dialog:close');

  // After pin-it and review notifications have been displayed,
  // no further notification should be shown
  await expectNoPageNotification(PAGE_URL, 'pin-it');
  await expectNoPageNotification(PAGE_URL, 'review');
}

export async function setupExtension() {
  if (setupExtension.done) return;

  await browser.url('ghostery:onboarding');

  if (await getExtensionElement('view:success').isDisplayed()) {
    setupExtension.done = true;
    return;
  }

  if (browser.isFirefox) {
    await getExtensionElement('button:enable').click();
    await getExtensionElement('button:filtering-mode:ghostery').click();

    await expect(getExtensionElement('view:success')).toBeDisplayed();
    await waitForIdleBackgroundTasks();
  }

  await dismissNotifications();

  setupExtension.done = true;
}

// Loads a third-party `<script>` from the page context and reports whether
// the request was blocked (onerror) or fetched successfully (onload).
export async function loadThirdPartyScript(src) {
  return await browser.execute((src) => {
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => {
        script.remove();
        resolve('loaded');
      };
      script.onerror = () => {
        script.remove();
        resolve('blocked');
      };
      setTimeout(() => {
        script.remove();
        resolve('timeout');
      }, 5000);
      document.head.appendChild(script);
    });
  }, src);
}
