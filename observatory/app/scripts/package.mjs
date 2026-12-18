import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'three/addons/libs/fflate.module.js';

const root = new URL('../', import.meta.url);
const output = new URL('dist/download/', root);
const fontLicense = await readFile(new URL('licenses/NotoSerifSC-OFL.txt', root), 'utf8');
const libraryLicense = await readFile(new URL('licenses/Three.js-MIT.txt', root), 'utf8');
const page = await readFile(new URL('dist/index.html', root), 'utf8');
const standalone = page + '\n<!-- Noto Serif SC\n' + fontLicense + '\nThree.js\n' + libraryLicense + '\n-->\n';

await mkdir(output, { recursive: true });
await writeFile(new URL('end-of-time.html', output), standalone);

const entries = {};
async function addFile(path) {
  entries['the-end-of-time/' + path] = await readFile(new URL(path, root));
}

for (const path of ['README.md', 'index.html', 'vite.config.js', 'package.json', 'package-lock.json', 'check.mjs']) {
  await addFile(path);
}
for (const directory of ['licenses', 'src', 'scripts']) {
  const contents = await readdir(fileURLToPath(new URL(directory + '/', root)), { withFileTypes: true });
  for (const entry of contents) {
    if (entry.isFile()) await addFile(directory + '/' + entry.name);
  }
}
entries['the-end-of-time/end-of-time.html'] = Buffer.from(standalone);
await writeFile(new URL('end-of-time-source.zip', output), zipSync(entries, { level: 8 }));
