import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((res) => {
      timer = setTimeout(res, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function isExecutableFile(filePath) {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

const isProcessExited = (proc) => proc.exitCode !== null || proc.signalCode !== null;

/**
 * Locate a Chromium-based browser executable (CHROME_BIN, Windows Chrome/Edge, macOS, or Linux).
 */
export function findBrowserExecutable() {
  const envBin = process.env.CHROME_BIN?.trim();
  if (envBin) {
    if (isExecutableFile(envBin)) return envBin;
    throw new Error(`CHROME_BIN is set to "${envBin}", but no executable file exists at that path.`);
  }

  const winCandidates = process.platform === 'win32' ? [
    join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe')] : []),
    join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'Microsoft\\Edge\\Application\\msedge.exe')] : []),
  ] : [];

  const posixCandidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ];

  const candidates = [...new Set([...winCandidates, ...posixCandidates])];
  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) return candidate;
  }

  throw new Error(
    `Could not find Chrome or Edge executable. Set CHROME_BIN or install Chrome/Edge. Checked:\n${candidates.join('\n')}`
  );
}

function startStaticServer(rootDir) {
  const root = resolve(rootDir);
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    let filePath = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    try {
      if (existsSync(filePath) && statSync(filePath).isDirectory()) {
        filePath = join(filePath, 'index.html');
      }
      const data = readFileSync(filePath);
      const mime = MIME_TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': data.byteLength,
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    }
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

function waitTickOrProcStop(chromeProc, ms) {
  if (isProcessExited(chromeProc)) return Promise.resolve();
  return new Promise((res) => {
    const done = () => {
      clearTimeout(timer);
      chromeProc.off('error', done);
      chromeProc.off('exit', done);
      res();
    };
    const timer = setTimeout(done, ms);
    chromeProc.once('error', done);
    chromeProc.once('exit', done);
  });
}

async function waitForPageWsUrl(userDataDir, chromeProc, executablePath, getSpawnError, timeoutMs = 15000) {
  const portFile = join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const spawnErr = getSpawnError();
    if (spawnErr) {
      throw new Error(`Failed to launch browser "${executablePath}": ${spawnErr.message}`, { cause: spawnErr });
    }
    if (isProcessExited(chromeProc)) {
      throw new Error(
        `Browser exited unexpectedly (code=${chromeProc.exitCode}, signal=${chromeProc.signalCode}) before CDP became ready.`
      );
    }
    if (existsSync(portFile)) {
      let portText = '';
      try {
        portText = readFileSync(portFile, 'utf8').trim();
      } catch (err) {
        // Windows: antivirus / search indexer can briefly lock the freshly created
        // DevToolsActivePort file (EBUSY / EPERM). Treat as "not ready yet" and retry
        // on the next tick instead of failing the whole test suite.
        if (err.code !== 'EBUSY' && err.code !== 'EPERM' && err.code !== 'ENOENT') throw err;
      }
      const port = Number(portText.split(/\r?\n/)[0]);
      if (Number.isInteger(port) && port > 0) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/json/list`);
          const targets = await res.json();
          const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (page) return page.webSocketDebuggerUrl;
        } catch {
          // Retry until page target is exposed
        }
      }
    }
    await waitTickOrProcStop(chromeProc, 50);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for headless browser CDP endpoint.`);
}

async function createCdpSession(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener('open', resolveOpen, { once: true });
    ws.addEventListener('error', (ev) => rejectOpen(new Error(`CDP WebSocket error: ${ev.message || 'failed to connect'}`)), { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  const eventWaiters = new Set();
  const logs = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve: res, reject: rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(`CDP ${msg.error.message || 'protocol error'} (${msg.error.code ?? ''})`));
      else res(msg.result);
      return;
    }

    if (msg.method === 'Runtime.exceptionThrown') {
      const details = msg.params?.exceptionDetails;
      const desc = details?.exception?.description ?? details?.text ?? 'Unknown exception';
      logs.push(`[exception] ${desc}`);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params?.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`[console.${msg.params?.type}] ${text}`);
    }

    const set = listeners.get(msg.method);
    if (set) {
      for (const cb of [...set]) cb(msg.params);
    }
  });

  ws.addEventListener('close', () => {
    for (const { reject: rej } of pending.values()) {
      rej(new Error('CDP WebSocket closed before response arrived.'));
    }
    pending.clear();
    for (const waiter of [...eventWaiters]) {
      waiter.fail(new Error('CDP WebSocket closed before event arrived.'));
    }
    eventWaiters.clear();
    listeners.clear();
  });

  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      if (ws.readyState !== WebSocket.OPEN) {
        rej(new Error(`Cannot send CDP command "${method}": WebSocket is not open.`));
        return;
      }
      const id = ++nextId;
      pending.set(id, { resolve: res, reject: rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const waitForEvent = (method, timeoutMs = 30000) => {
    if (ws.readyState !== WebSocket.OPEN) {
      return {
        promise: Promise.reject(new Error(`Cannot wait for CDP event "${method}": WebSocket is not open.`)),
        cancel: () => {},
      };
    }

    let set = listeners.get(method);
    if (!set) {
      set = new Set();
      listeners.set(method, set);
    }
    let timer;
    let onEvent;
    let waiter;

    const cleanup = () => {
      clearTimeout(timer);
      if (onEvent) set.delete(onEvent);
      if (set.size === 0) listeners.delete(method);
      if (waiter) eventWaiters.delete(waiter);
    };

    const promise = new Promise((res, rej) => {
      waiter = {
        fail: (err) => {
          cleanup();
          rej(err);
        },
      };
      eventWaiters.add(waiter);

      timer = setTimeout(() => {
        cleanup();
        rej(new Error(`Timed out after ${timeoutMs}ms waiting for CDP event "${method}".`));
      }, timeoutMs);

      onEvent = (params) => {
        cleanup();
        res(params);
      };
      set.add(onEvent);
    });

    return { promise, cancel: cleanup };
  };

  return { ws, send, waitForEvent, logs };
}

async function closeChromeProcess(chromeProc, send, getSpawnError) {
  if (!chromeProc || getSpawnError?.() || chromeProc.pid == null || isProcessExited(chromeProc)) {
    return;
  }

  let onExit;
  let onError;
  const exited = new Promise((res) => {
    onExit = res;
    onError = res;
    chromeProc.once('exit', onExit);
    chromeProc.once('error', onError);
  });

  try {
    if (send) {
      await withTimeout(send('Browser.close').catch(() => {}), 1000);
    }

    if (!isProcessExited(chromeProc) && !getSpawnError?.()) {
      await withTimeout(exited, 1500);
    }

    if (!isProcessExited(chromeProc) && !getSpawnError?.()) {
      try {
        chromeProc.kill('SIGKILL');
      } catch {
        // Ignore if already exited
      }
      if (process.platform === 'win32' && chromeProc.pid) {
        spawnSync('taskkill', ['/F', '/T', '/PID', String(chromeProc.pid)], { stdio: 'ignore' });
      }
      await withTimeout(exited, 1000);
    }
  } finally {
    chromeProc.off('exit', onExit);
    chromeProc.off('error', onError);
  }
}

/**
 * Start a static HTTP server and a headless Chromium/Chrome page over CDP, run `fn`, and clean up all handles.
 */
export async function withHeadlessPage(fn, opts = {}) {
  const rootDir = opts.rootDir ?? REPO_ROOT;
  const width = opts.width ?? 1280;
  const height = opts.height ?? 800;
  const deviceScaleFactor = opts.deviceScaleFactor ?? 1;
  const executablePath = opts.executablePath ?? findBrowserExecutable();

  let httpServer;
  let userDataDir;
  let chrome;
  let spawnError = null;
  let session;

  try {
    httpServer = await startStaticServer(rootDir);
    userDataDir = mkdtempSync(join(tmpdir(), 'bot-avatar-cdp-'));
    chrome = spawn(
      executablePath,
      [
        '--headless=new',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-extensions',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        `--window-size=${width},${height}`,
        'about:blank',
      ],
      { stdio: 'ignore' }
    );
    chrome.on('error', (err) => {
      spawnError = err;
    });

    const wsUrl = await waitForPageWsUrl(userDataDir, chrome, executablePath, () => spawnError);
    session = await createCdpSession(wsUrl);
    const { send, waitForEvent, logs } = session;

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile: false,
    });

    const evaluate = async (expression) => {
      const res = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res?.exceptionDetails) {
        const desc = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'Evaluation error';
        throw new Error(desc);
      }
      return res?.result?.value;
    };

    const navigate = async (pathOrUrl) => {
      const targetUrl = /^(https?:|about:|data:)/i.test(pathOrUrl)
        ? pathOrUrl
        : new URL(pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`, httpServer.baseUrl).toString();

      const currentUrl = await evaluate('location.href').catch(() => '');
      const stripHash = (u) => u.split('#')[0];
      const sameDocHashNav = targetUrl.includes('#') && stripHash(targetUrl) === stripHash(currentUrl);

      if (sameDocHashNav) {
        await send('Page.navigate', { url: targetUrl });
        return;
      }

      const loaded = waitForEvent('Page.loadEventFired');
      loaded.promise.catch(() => {});
      try {
        const navRes = await send('Page.navigate', { url: targetUrl });
        if (navRes?.errorText) {
          throw new Error(`Navigation to "${targetUrl}" failed: ${navRes.errorText}`);
        }
        await loaded.promise;
      } finally {
        loaded.cancel();
      }
    };

    const screenshot = async (clip) => {
      const params = { format: 'png' };
      if (clip && typeof clip === 'object') {
        if ('width' in clip && 'height' in clip) {
          params.clip = { scale: 1, ...clip };
          params.captureBeyondViewport = true;
        } else if (clip.captureBeyondViewport) {
          params.captureBeyondViewport = true;
        }
      }
      const res = await send('Page.captureScreenshot', params);
      return Buffer.from(res.data, 'base64');
    };

    await fn({
      baseUrl: httpServer.baseUrl,
      evaluate,
      navigate,
      screenshot,
      logs,
      send,
      setViewport: (w, h, dpr = 1) =>
        send('Emulation.setDeviceMetricsOverride', {
          width: w,
          height: h,
          deviceScaleFactor: dpr,
          mobile: false,
        }),
    });
  } finally {
    await closeChromeProcess(chrome, session?.send, () => spawnError);
    if (session?.ws && session.ws.readyState <= WebSocket.OPEN) {
      session.ws.close();
    }
    if (httpServer) {
      await httpServer.close();
    }
    if (userDataDir) {
      try {
        rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
      } catch {
        // Best-effort cleanup if OS holds a transient handle
      }
    }
  }
}
