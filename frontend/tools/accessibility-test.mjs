#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';

const host = '127.0.0.1';
const port = 4174;
const baseUrl = `http://${host}:${port}/musie/`;
const viteEntry = path.resolve('node_modules/vite/bin/vite.js');

if (!existsSync('dist/index.html')) {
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

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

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

let browser;
let context;
try {
  await waitForServer();
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });

  const skipLink = page.getByRole('link', { name: 'Saltar al contenido principal' });
  await page.keyboard.press('Tab');
  if (!(await skipLink.evaluate((link) => link === document.activeElement))) {
    throw new Error('The skip link is not the first keyboard-focusable control');
  }
  await page.keyboard.press('Enter');
  if (new URL(page.url()).hash !== '#main-content') {
    throw new Error('The skip link did not navigate to the main content');
  }

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  for (const violation of results.violations) {
    console.error(
      `[${violation.impact ?? 'unknown'}] ${violation.id}: ${violation.help} (${violation.nodes.length} nodes)`
    );
    for (const node of violation.nodes) {
      console.error(`  ${node.target.join(', ')} — ${node.failureSummary ?? violation.help}`);
      console.error(`    ${node.html}`);
    }
  }

  const blockingViolations = results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious'
  );
  if (blockingViolations.length > 0) {
    throw new Error(
      `Accessibility scan found ${blockingViolations.length} serious or critical violation(s)`
    );
  }

  console.log(
    `Accessibility test passed: ${results.passes.length} rules passed; ${results.violations.length} non-blocking violation(s).`
  );
} finally {
  await context?.close();
  await browser?.close();
  if (server.exitCode === null) {
    server.kill('SIGTERM');
  }
  await Promise.race([new Promise((resolve) => server.once('exit', resolve)), sleep(2000)]);
}
