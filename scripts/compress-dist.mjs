// 打包后给 dist/ 里的文本文件生成预压缩版（.br 和 .gz），服务器（server/static.mjs）按浏览器支持直接发。
// 只压缩 1KB 以上、压完确实变小的文件；图片（png / webp）本身已压缩，跳过。
// 用法：npm run build 的最后一步自动运行；也可以单独 node scripts/compress-dist.mjs

import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const dist = resolve(fileURLToPath(new URL('..', import.meta.url)), 'dist');
const TEXT = new Set(['.html', '.js', '.css', '.svg', '.json', '.md']);
const MIN = 1024;

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

let files = 0;
let before = 0;
let after = 0;
for (const file of [...walk(dist)]) {
  // 上次留下的压缩文件先删掉，免得原文件变了压缩版还是旧的
  if (file.endsWith('.br') || file.endsWith('.gz')) {
    rmSync(file);
    continue;
  }
}
for (const file of walk(dist)) {
  if (!TEXT.has(extname(file)) || statSync(file).size < MIN) continue;
  const raw = readFileSync(file);
  const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
  const gz = gzipSync(raw, { level: 9 });
  if (br.length < raw.length) writeFileSync(`${file}.br`, br);
  if (gz.length < raw.length) writeFileSync(`${file}.gz`, gz);
  files++;
  before += raw.length;
  after += Math.min(br.length, raw.length);
}
console.log(`预压缩 ${files} 个文件：${(before / 1024).toFixed(0)} KB → brotli ${(after / 1024).toFixed(0)} KB`);
