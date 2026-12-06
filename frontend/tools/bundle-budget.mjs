import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const distDirectory = resolve('dist');
const assetsDirectory = resolve(distDirectory, 'assets');
const entryBudgets = {
  rawBytes: 550_000,
  gzipBytes: 165_000,
};

const html = await readFile(resolve(distDirectory, 'index.html'), 'utf8');
const entrySource = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1];
if (!entrySource) {
  throw new Error('Could not find the JavaScript entrypoint in dist/index.html');
}

const entryName = basename(new URL(entrySource, 'https://build.local').pathname);
const javascriptFiles = (await readdir(assetsDirectory)).filter((file) => file.endsWith('.js'));
if (javascriptFiles.length === 0) {
  throw new Error('No JavaScript chunks found in dist/assets');
}

const chunks = await Promise.all(
  javascriptFiles.map(async (file) => {
    const path = resolve(assetsDirectory, file);
    const [content, fileStats] = await Promise.all([readFile(path), stat(path)]);
    return {
      name: file,
      rawBytes: fileStats.size,
      gzipBytes: gzipSync(content).length,
    };
  })
);

console.log('JavaScript chunks (kB raw / kB gzip):');
for (const chunk of chunks.sort((left, right) => right.rawBytes - left.rawBytes)) {
  console.log(
    `- ${chunk.name}: ${(chunk.rawBytes / 1000).toFixed(2)} / ${(chunk.gzipBytes / 1000).toFixed(2)}`
  );
}

const entryChunk = chunks.find((chunk) => chunk.name === entryName);
if (!entryChunk) {
  throw new Error(`Entrypoint chunk ${entryName} was not found in dist/assets`);
}

console.log(
  `Main entry budget: ${(entryChunk.rawBytes / 1000).toFixed(2)} / ${(entryChunk.gzipBytes / 1000).toFixed(2)} kB; limits ${(entryBudgets.rawBytes / 1000).toFixed(0)} / ${(entryBudgets.gzipBytes / 1000).toFixed(0)} kB`
);

const exceeded = [];
if (entryChunk.rawBytes > entryBudgets.rawBytes) {
  exceeded.push('raw');
}
if (entryChunk.gzipBytes > entryBudgets.gzipBytes) {
  exceeded.push('gzip');
}

if (exceeded.length > 0) {
  throw new Error(`Main JavaScript entry exceeds its ${exceeded.join(' and ')} size budget`);
}
