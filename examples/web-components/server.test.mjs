// The port the example server listens on: PORT when a host such as Cloud Run or Railway sets it, and 7107 when PORT
// is unset or is not a TCP port. The page is then reachable on that port and not on the other one.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('./server.mjs', import.meta.url));

function envWith(port) {
  const env = { ...process.env };
  if (port === undefined) {
    delete env.PORT;
  } else {
    env.PORT = port;
  }
  return env;
}

async function freePort() {
  const probe = createServer().listen(0);
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

async function statusOf(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`);
    return response.status;
  } catch {
    return 0;
  }
}

async function withServer(port, run) {
  const child = spawn(process.execPath, [SERVER], {
    env: envWith(port),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  try {
    const started = Date.now();
    while (!stdout.includes('Bookshop on') && Date.now() - started < 5000) {
      if (child.exitCode !== null) {
        throw new Error(`server exited ${child.exitCode}: ${stderr || stdout}`);
      }
      await delay(50);
    }
    assert.match(stdout, /Bookshop on http:\/\/localhost:\d+/);
    await run(stdout);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
  }
}

test('PORT names the port the page is served on, and 7107 stays closed', async () => {
  const port = await freePort();
  await withServer(String(port), async (stdout) => {
    assert.match(stdout, new RegExp(`localhost:${port}`));
    assert.equal(await statusOf(port), 200);
    assert.equal(await statusOf(7107), 0);
  });
});

test('with no PORT the page is still served on 7107', async () => {
  await withServer(undefined, async (stdout) => {
    assert.match(stdout, /localhost:7107/);
    assert.equal(await statusOf(7107), 200);
  });
});

test('an unset or invalid PORT keeps the page on 7107', async () => {
  for (const port of ['', 'nope', '0', '-1', '65536', '8099.5']) {
    await withServer(port, async (stdout) => {
      assert.match(stdout, /localhost:7107/, port);
      assert.equal(await statusOf(7107), 200, port);
    });
  }
});
