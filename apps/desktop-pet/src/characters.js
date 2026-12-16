'use strict';

// Each renderer owns a small working set of decoded packs. Only the latest
// selection may change the rig, even if the previous disk read finishes later.
function createCharacterLoader({ load, define, release, select, failed }) {
  const cache = new Map();
  const pending = new Map();
  let selection;

  return async function choose(id, version) {
    const key = JSON.stringify([id, version]);
    if (selection?.key === key) return;
    const request = { key };
    selection = request;
    try {
      if (cache.get(id) !== version || !cache.has(id)) {
        if (!pending.has(key)) {
          pending.set(key, load(id).finally(() => pending.delete(key)));
        }
        const pack = await pending.get(key);
        if (selection !== request) return;
        define(id, pack);
      }
      cache.delete(id);
      cache.set(id, version);
      select(id);
      if (cache.size > 3) {
        const oldest = cache.keys().next().value;
        cache.delete(oldest);
        release(oldest);
      }
    } catch (error) {
      if (selection !== request) return;
      selection = undefined;
      failed(error);
    }
  };
}

if (typeof module !== 'undefined') module.exports = { createCharacterLoader };
