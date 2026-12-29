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

import ghost from '/icons/icon.svg?raw';
import styles from './notification.css?raw';

const NOTIFICATION_TIMEOUT = 5000; // milliseconds

export function createOverlay(player) {
  const markers = document.createElement('ghostery-sponsorblock-markers');
  const label = document.createElement('ghostery-sponsorblock-label');
  label.textContent = chrome.i18n.getMessage('sponsorblock_segment');

  let ranges = [];
  let markedDuration;
  let notification;
  let timeout;

  function mark(segments, duration) {
    if (duration !== markedDuration) {
      markedDuration = duration;
      ranges = segments;
      label.remove();
      markers.remove();
      markers.replaceChildren();
      if (!Number.isFinite(duration)) return;

      for (const { start, end } of segments) {
        if (start >= duration) continue;
        const marker = document.createElement('div');
        marker.style.left = `${(100 * start) / duration}%`;
        marker.style.width = `${(100 * (Math.min(duration, end) - start)) / duration}%`;
        markers.append(marker);
      }
    }

    // YouTube sometimes builds or replaces the controls after the video loads.
    if (!markers.isConnected && markers.childElementCount) {
      player.querySelector('.ytp-progress-bar')?.append(markers);
    }
  }

  function hover({ clientX }) {
    if (!markers.isConnected) return label.remove();
    const pill = player.querySelector('.ytp-tooltip-progress-bar-pill');
    if (!pill) return label.remove();

    const { left, width } = markers.getBoundingClientRect();
    const time = ((clientX - left) / width) * markedDuration;
    if (time >= markedDuration || !ranges.some(({ start, end }) => start <= time && time < end)) {
      label.remove();
    } else if (label.parentElement !== pill) {
      pill.append(label);
    }
  }
  player.addEventListener('pointermove', hover, true);

  function dismiss() {
    clearTimeout(timeout);
    notification?.remove();
    notification = null;
  }

  function notify(undo) {
    dismiss();
    notification = document.createElement('ghostery-sponsorblock');
    const root = notification.attachShadow({ mode: __DEBUG__ ? 'open' : 'closed' });
    const style = document.createElement('style');
    style.textContent = styles;

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = chrome.i18n.getMessage('sponsorblock_undo');
    button.addEventListener('click', () => {
      dismiss();
      undo();
    });

    const icon = new DOMParser().parseFromString(ghost, 'image/svg+xml').documentElement;
    icon.setAttribute('aria-hidden', 'true');
    const message = document.createElement('div');
    message.setAttribute('role', 'status');
    message.append(icon, chrome.i18n.getMessage('sponsorblock_skipped'), button);
    root.append(style, message);

    // Don't let interactions with Undo trigger the player's own controls.
    for (const type of [
      'click',
      'dblclick',
      'mousedown',
      'pointerdown',
      'touchstart',
      'keydown',
      'keypress',
      'keyup',
    ]) {
      notification.addEventListener(type, (event) => event.stopPropagation());
    }
    player.append(notification);
    timeout = setTimeout(dismiss, NOTIFICATION_TIMEOUT);
  }

  return {
    mark,
    notify,
    remove() {
      player.removeEventListener('pointermove', hover, true);
      markers.remove();
      label.remove();
      dismiss();
    },
  };
}
