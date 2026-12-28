// The port the example server listens on: PORT when a host such as Cloud Run or Railway sets it, and 7107 when PORT
// is unset or is not a TCP port. The page is then reachable on that port and not on the other one.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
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

async function statusOf(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`);
    return response.status;
  } catch {
    return 0;
  }
}

async function withServer(port, run, script = SERVER) {
  const child = spawn(process.execPath, [script], {
    env: envWith(port),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Observe exit before the startup loop can see a child that has already stopped.
  const exited = once(child, 'exit').catch(() => undefined);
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
    child.kill();
    await exited;
  }
}

test('PORT names the port the page is served on, and 7107 stays closed', async () => {
  await withServer('8099', async (stdout) => {
    assert.match(stdout, /localhost:8099/);
    assert.equal(await statusOf(8099), 200);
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


test('a server that exits before startup reports its error instead of hanging', { timeout: 5000 }, async () => {
  const missingScript = fileURLToPath(new URL('./missing-server-for-test.mjs', import.meta.url));
  await assert.rejects(withServer(undefined, async () => {
    assert.fail('The server must not start');
  }, missingScript), /server exited 1/);
});
