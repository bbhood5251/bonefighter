// 读 zip 包（导入装备方案包用）：只支持不压缩和 deflate 两种，够读普通工具打出来的包。

import { tr } from '../i18n/lang';

const MAX_ENTRIES = 300;
const MAX_FILE = 8 * 1024 * 1024;
const MAX_TOTAL = 48 * 1024 * 1024;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** zip 里的文件：路径（用 / 分隔）→ 内容。目录不算。包坏了 / 太大就抛错 */
export async function unzip(buf: Uint8Array): Promise<Map<string, Uint8Array>> {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // 中央目录结尾记录在文件末尾（后面最多跟 64 KB 注释）
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error(tr('不是 zip 文件', 'Not a zip file'));
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if (count > MAX_ENTRIES) throw new Error(tr(`zip 里的文件太多（${count} 个）`, `Too many files in the zip (${count})`));
  const out = new Map<string, Uint8Array>();
  const utf8 = new TextDecoder();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || v.getUint32(at, true) !== 0x02014b50) throw new Error(tr('zip 文件坏了', 'The zip file is corrupted'));
    const method = v.getUint16(at + 10, true);
    const packed = v.getUint32(at + 20, true);
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const extraLen = v.getUint16(at + 30, true);
    const commentLen = v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = utf8.decode(buf.subarray(at + 46, at + 46 + nameLen)).replace(/\\/g, '/');
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (size > MAX_FILE || (total += size) > MAX_TOTAL) throw new Error(tr('zip 里的文件太大', 'The files in the zip are too large'));
    if (local + 30 > buf.length || v.getUint32(local, true) !== 0x04034b50) throw new Error(tr('zip 文件坏了', 'The zip file is corrupted'));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = buf.subarray(start, start + packed);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, await inflate(data));
    else throw new Error(tr(`zip 里的 ${name} 用了不支持的压缩方式`, `${name} in the zip uses an unsupported compression method`));
  }
  return out;
}
