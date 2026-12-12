// 打 itch.io 上传包：把 itch/ 下的外壳页打成 dist-itch/bone-fighter-itch.zip（index.html 在 zip 根目录）。
// 用法：npm run itch            用 itch/index.html 里写的游戏地址
//       npm run itch -- <url>   换成别的游戏地址（例如测试服），只影响这次打的包
// 上传设置见 docs/itch.md。

import { deflateRawSync, crc32 } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const src = join(root, 'itch');
const outDir = join(root, 'dist-itch');
const out = join(outDir, 'bone-fighter-itch.zip');
const url = process.argv[2];

if (url && !/^https:\/\/[^\s'"<>]+$/.test(url)) {
  console.error(`✗ 游戏地址要是 https:// 开头的网址：${url}`);
  process.exit(1);
}

const files = readdirSync(src).map((name) => {
  let data = readFileSync(join(src, name));
  if (name === 'index.html' && url) {
    const html = data.toString('utf8');
    const next = html.replace(/var GAME_URL = '[^']*';/, `var GAME_URL = '${url.endsWith('/') ? url : url + '/'}';`);
    if (next === html) {
      console.error('✗ itch/index.html 里找不到 GAME_URL');
      process.exit(1);
    }
    data = Buffer.from(next, 'utf8');
  }
  return { name, data };
});

// 最小的 zip（deflate，无目录）：itch.io 只要求根目录有 index.html
const parts = [];
const central = [];
let offset = 0;
for (const f of files) {
  const name = Buffer.from(f.name, 'utf8');
  const comp = deflateRawSync(f.data, { level: 9 });
  const crc = crc32(f.data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // 解压需要的版本
  local.writeUInt16LE(0x0800, 6); // 文件名是 UTF-8
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt32LE(0, 10); // 时间日期
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(f.data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  parts.push(local, name, comp);

  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0);
  c.writeUInt16LE(20, 4);
  c.writeUInt16LE(20, 6);
  c.writeUInt16LE(0x0800, 8);
  c.writeUInt16LE(8, 10);
  c.writeUInt32LE(0, 12);
  c.writeUInt32LE(crc, 16);
  c.writeUInt32LE(comp.length, 20);
  c.writeUInt32LE(f.data.length, 24);
  c.writeUInt16LE(name.length, 28);
  c.writeUInt32LE(offset, 42);
  central.push(c, name);
  offset += local.length + name.length + comp.length;
}
const cdSize = central.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cdSize, 12);
end.writeUInt32LE(offset, 16);

mkdirSync(outDir, { recursive: true });
writeFileSync(out, Buffer.concat([...parts, ...central, end]));
const game = /var GAME_URL = '([^']*)'/.exec(files.find((f) => f.name === 'index.html').data.toString('utf8'))[1];
console.log(`✓ ${out}（${files.length} 个文件）→ 游戏地址 ${game}`);
