import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const host = '127.0.0.1';
const port = 4173;
const baseUrl = `http://${host}:${port}/musie/`;
const viteEntry = path.resolve('node_modules/vite/bin/vite.js');

if (!existsSync('dist') || !existsSync('dist/index.html')) {
  throw new Error('Production build not found: run npm run build first');
}

const server = spawn(
  process.execPath,
  [viteEntry, 'preview', '--host', host, '--port', String(port), '--strictPort'],
  { cwd: process.cwd(), stdio: 'pipe' }
);

let serverOutput = '';
server.stdout.on('data', (chunk) => {
  serverOutput += chunk.toString();
});
server.stderr.on('data', (chunk) => {
  serverOutput += chunk.toString();
});

const sleep = (milliseconds) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

const waitForServer = async (timeoutMs = 15000) => {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Preview server exited with code ${server.exitCode}\n${serverOutput}`);
    }

    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
      // The preview server may not be ready yet.
    }

    await sleep(100);
  }

  throw new Error(`Preview server did not become ready\n${serverOutput}`);
};

const verifyResponse = async (url, expectedTypePrefix) => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (expectedTypePrefix && !contentType.toLowerCase().includes(expectedTypePrefix)) {
    throw new Error(
      `${url} returned Content-Type "${contentType}", expected "${expectedTypePrefix}"`
    );
  }

  return response;
};

try {
  await waitForServer();

  const indexResponse = await verifyResponse(baseUrl, 'text/html');
  const html = await indexResponse.text();
  if (!html.includes('<div id="root"></div>')) {
    throw new Error(`${baseUrl} did not contain the React root`);
  }

  await verifyResponse(`${baseUrl}manifest.webmanifest`, 'application/manifest+json');
  await verifyResponse(`${baseUrl}sw.js`, 'javascript');
  await verifyResponse(`${baseUrl}musie-logo.png`, 'image/');

  const distIndex = await readFile(path.resolve('dist/index.html'), 'utf8');
  const entryMatches = [...distIndex.matchAll(/(?:src|href)="(\/musie\/[^"]+\.(?:js|css))"/g)];
  if (entryMatches.length === 0) {
    throw new Error('dist/index.html does not reference a production JS or CSS asset');
  }

  const servedPaths = new Set(entryMatches.map((match) => match[1]));
  for (const servedPath of servedPaths) {
    const expectedType = servedPath.endsWith('.css') ? 'text/css' : 'javascript';
    await verifyResponse(`http://${host}:${port}${servedPath}`, expectedType);
  }

  console.log(`Smoke test passed: ${baseUrl}`);
  console.log(
    `Verified manifest, service worker, icon and ${servedPaths.size} built entry assets.`
  );
} finally {
  if (server.exitCode === null) {
    server.kill('SIGTERM');
  }
  await Promise.race([new Promise((resolve) => server.once('exit', resolve)), sleep(2000)]);
}
