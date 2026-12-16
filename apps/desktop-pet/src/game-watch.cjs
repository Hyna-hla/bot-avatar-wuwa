'use strict';

const { execFile } = require('node:child_process');
const GAME = 'Client-Win64-Shipping.exe';

// Use the existing optional Win32 binding. Keep only a boolean, and release
// the snapshot on every path, including early matches and native exceptions.
function createGameProbe() {
  const koffi = require('koffi');
  const kernel = koffi.load('kernel32.dll');
  const entry = koffi.struct({
    dwSize: 'uint32_t', cntUsage: 'uint32_t', th32ProcessID: 'uint32_t',
    th32DefaultHeapID: 'uintptr_t', th32ModuleID: 'uint32_t', cntThreads: 'uint32_t',
    th32ParentProcessID: 'uint32_t', pcPriClassBase: 'int32_t', dwFlags: 'uint32_t',
    szExeFile: koffi.array('uint16_t', 260),
  });
  const snapshot = kernel.func('intptr_t __stdcall CreateToolhelp32Snapshot(uint32_t, uint32_t)');
  const first = kernel.func('int __stdcall Process32FirstW(intptr_t, void *)');
  const next = kernel.func('int __stdcall Process32NextW(intptr_t, void *)');
  const close = kernel.func('int __stdcall CloseHandle(intptr_t)');
  const buffer = Buffer.alloc(koffi.sizeof(entry));
  const offset = koffi.offsetof(entry, 'szExeFile');
  const name = GAME.toLowerCase();
  return async () => {
    // Snapshot creation can take several milliseconds. Keep it off the UI thread.
    const handle = await new Promise((resolve, reject) => {
      snapshot.async(2, 0, (error, value) => error ? reject(error) : resolve(value));
    });
    if (Number(handle) === -1) throw new Error('Game snapshot unavailable');
    try {
      buffer.writeUInt32LE(buffer.length);
      if (!first(handle, buffer)) throw new Error('Game snapshot unreadable');
      do {
        if (buffer.readUInt16LE(offset + name.length * 2) === 0 &&
            buffer.toString('utf16le', offset, offset + name.length * 2).toLowerCase() === name) return true;
      } while (next(handle, buffer));
      return false;
    } finally {
      close(handle);
    }
  };
}

function createGameWatch(onChange) {
  let probe;
  let timer;
  let pending;
  let epoch = 0;
  let checking = false;
  async function check() {
    if (checking || pending) return;
    const generation = epoch;
    if (probe) {
      let active;
      checking = true;
      try {
        active = await probe();
      } catch {
        probe = null;
      } finally {
        checking = false;
      }
      if (generation !== epoch) return;
      if (probe) {
        onChange(active);
        return;
      }
    }
    const child = execFile('tasklist', ['/FI', 'IMAGENAME eq ' + GAME, '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 4000 }, (error, stdout) => {
        if (child !== pending) return;
        pending = null;
        if (!error) onChange(stdout.toLowerCase().includes('"' + GAME.toLowerCase() + '"'));
      });
    pending = child;
  }
  function stop() {
    epoch++;
    clearInterval(timer);
    timer = null;
    pending?.kill();
    pending = null;
  }
  function start() {
    if (timer || process.platform !== 'win32') return;
    if (probe === undefined) {
      try { probe = createGameProbe(); } catch { probe = null; }
    }
    timer = setInterval(check, 5000);
    check();
  }
  return { start, stop };
}

module.exports = { createGameProbe, createGameWatch };
