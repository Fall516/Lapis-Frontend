import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const presetDirectory = path.join(root, 'docs', 'icon-presets');
const publicDirectory = path.join(root, 'public');
const presets = {
  DEFAULT: 'DEFAULT_K04_D02_kashmir_abyssal_cradle.png',
  K04: 'DEFAULT_K04_D02_kashmir_abyssal_cradle.png',
  M2: 'M2_stepped_three_tile_sapphire.png',
};

const presetName = String(process.argv[2] || '').trim().toUpperCase();
if (!presets[presetName]) {
  console.log('Available Lapis app-icon presets');
  console.log('  DEFAULT, K04  Default moonlit sapphire droplet');
  console.log('  M2            Geometric stepped sapphire');
  console.log('Usage: npm run set-icon -- DEFAULT');
  process.exit(presetName ? 1 : 0);
}

const source = path.join(presetDirectory, presets[presetName]);
await fs.access(source);
const outputs = [
  ['app-icon.png', 1024],
  ['app-icon-512.png', 512],
  ['app-icon-192.png', 192],
  ['app-icon-180.png', 180],
  ['app-icon-32.png', 32],
];
const temporaryFiles = [];
try {
  for (const [fileName, size] of outputs) {
    const temporaryFile = path.join(publicDirectory, `${fileName}.tmp.png`);
    await sharp(source).resize(size, size, { fit: 'cover', kernel: sharp.kernel.lanczos3 }).png().toFile(temporaryFile);
    temporaryFiles.push([temporaryFile, path.join(publicDirectory, fileName)]);
  }
  const temporaryFile = path.join(publicDirectory, 'app-icon-maskable-512.png.tmp.png');
  await sharp(source)
    .resize(410, 410, { fit: 'contain', background: '#03050a', kernel: sharp.kernel.lanczos3 })
    .extend({ top: 51, bottom: 51, left: 51, right: 51, background: '#03050a' })
    .png()
    .toFile(temporaryFile);
  temporaryFiles.push([temporaryFile, path.join(publicDirectory, 'app-icon-maskable-512.png')]);
  for (const [temporaryFilePath, destination] of temporaryFiles) await fs.copyFile(temporaryFilePath, destination);
} finally {
  await Promise.all(temporaryFiles.map(([temporaryFilePath]) => fs.rm(temporaryFilePath, { force: true })));
}
console.log(`Installed ${presetName}. Generated all icon sizes and Android maskable padding.`);
