'use strict';

// A renderer can die without closing its BrowserWindow. Preserve the window,
// but stop capturing clicks until the replacement has a fresh silhouette.
function createRecovery({ reload, reset, exhausted, now = Date.now }) {
  let timer;
  let failures = [];
  let closed = false;
  function fail() {
    if (closed || timer) return;
    reset();
    const time = now();
    failures = failures.filter(t => time - t < 60000);
    if (failures.length >= 3) {
      exhausted();
      return;
    }
    const delay = 300 * 2 ** failures.length;
    failures.push(time);
    timer = setTimeout(() => {
      timer = null;
      if (!closed) reload();
    }, delay);
  }
  function dispose() {
    closed = true;
    clearTimeout(timer);
  }
  return { fail, dispose };
}

module.exports = { createRecovery };
