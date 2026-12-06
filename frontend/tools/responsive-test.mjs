#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

const host = '127.0.0.1';
const port = 4176;
const baseUrl = `http://${host}:${port}/musie/`;
const viteEntry = path.resolve('node_modules/vite/bin/vite.js');
const viewports = [
  { name: 'desktop', width: 1440, height: 900, mobileTabs: false },
  { name: 'mobile', width: 390, height: 844, mobileTabs: true },
  { name: 'compact landscape', width: 844, height: 390, mobileTabs: true },
  { name: 'short height', width: 844, height: 320, mobileTabs: true },
];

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

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const seedCurrentTrack = async (page) => {
  await page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('keyval-store', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('keyval')) {
          request.result.createObjectStore('keyval');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    await new Promise((resolve, reject) => {
      const transaction = database.transaction('keyval', 'readwrite');
      transaction.objectStore('keyval').put(
        {
          state: {
            currentTrack: {
              id: 'responsive-test-track',
              title: 'Responsive test track',
              artist: 'Musie test',
              coverUrl: '',
              audioUrl: '',
            },
          },
          version: 9,
        },
        'musie-pwa-storage'
      );
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  });
  await page.reload({ waitUntil: 'networkidle' });
};

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ headless: true });

  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.locator('main#main-content').waitFor({ state: 'visible' });

      if (viewport.name === 'short height') {
        await seedCurrentTrack(page);
        await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
      }

      const mobileTabsVisible = await page.locator('.mobile-tabs-shell').isVisible();
      assert(
        mobileTabsVisible === viewport.mobileTabs,
        `${viewport.name}: mobile navigation visibility was ${mobileTabsVisible}`
      );
      const sidebarVisible = await page.locator('aside').isVisible();
      assert(
        sidebarVisible === !viewport.mobileTabs,
        `${viewport.name}: sidebar visibility was ${sidebarVisible}`
      );

      const libraryTab = viewport.mobileTabs
        ? page.getByRole('button', { name: 'Library', exact: true })
        : page
            .locator('li')
            .filter({ hasText: /^Library$/ })
            .first();
      await libraryTab.click();
      await page.getByRole('tablist', { name: 'Sección de biblioteca' }).waitFor();
      await page.getByText('ADD MUSIC', { exact: true }).waitFor();

      const horizontalOverflow = await page.evaluate(() => {
        const main = document.querySelector('main');
        return main ? main.scrollWidth > main.clientWidth + 1 : true;
      });
      assert(!horizontalOverflow, `${viewport.name}: main content overflows horizontally`);

      await page.getByRole('button', { name: 'Playlist', exact: true }).click();
      await page.getByRole('button', { name: 'Nueva playlist' }).click();

      const dialog = page.getByRole('dialog', { name: 'Crear playlist' });
      await dialog.waitFor({ state: 'visible' });
      const bounds = await dialog.boundingBox();
      assert(bounds, `${viewport.name}: playlist dialog has no visible bounds`);
      const dialogDimensions = await dialog.evaluate((element) => {
        const style = getComputedStyle(element);
        const overlayStyle = getComputedStyle(element.parentElement);
        const overlayBounds = element.parentElement.getBoundingClientRect();
        return {
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
          maxHeight: style.maxHeight,
          overflowY: style.overflowY,
          marginBlockStart: style.marginBlockStart,
          overlay: {
            top: overlayBounds.top,
            height: overlayBounds.height,
            alignItems: overlayStyle.alignItems,
            paddingBlockStart: overlayStyle.paddingBlockStart,
          },
        };
      });
      assert(
        bounds.x >= 0 &&
          bounds.y >= 0 &&
          bounds.x + bounds.width <= viewport.width + 1 &&
          bounds.y + bounds.height <= viewport.height + 1,
        `${viewport.name}: playlist dialog is outside the viewport: ${JSON.stringify({
          bounds,
          viewport,
          dialogDimensions,
        })}`
      );

      await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
      assert(pageErrors.length === 0, `${viewport.name}: ${pageErrors.join('; ')}`);
      console.log(
        `Responsive checks passed: ${viewport.name} (${viewport.width}x${viewport.height})`
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill('SIGTERM');
  }
  await Promise.race([new Promise((resolve) => server.once('exit', resolve)), sleep(2000)]);
}
