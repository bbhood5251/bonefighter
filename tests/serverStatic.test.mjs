import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStatic } from '../server/static.mjs';

// 静态文件（server/static.mjs）：带哈希的 /assets/ 长期缓存，其他文件每次确认（304），浏览器支持时发预压缩版

let dir;
let server;
let base;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bf-static-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><p>hi</p>');
  mkdirSync(join(dir, 'equipment'));
  writeFileSync(join(dir, 'equipment', 'helm.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(dir, 'assets', 'main-abc123.js'), 'console.log(1);'.repeat(200));
  writeFileSync(join(dir, 'assets', 'main-abc123.js.gz'), gzipSync('console.log(1);'.repeat(200)));
  server = createServer(createStatic(dir));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

// fetch 会自己解压并改请求头，这里用原生 http 看服务器实际发了什么
async function get(path, headers = {}) {
  const { request } = await import('node:http');
  return new Promise((resolve, reject) => {
    request(`${base}${path}`, { headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    })
      .on('error', reject)
      .end();
  });
}

describe('static files', () => {
  it('hashed assets are cached for a year', async () => {
    const r = await get('/assets/main-abc123.js');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toContain('immutable');
    expect(r.headers['cache-control']).toContain('max-age=31536000');
  });

  it('pages revalidate and answer 304 when unchanged', async () => {
    const first = await get('/');
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('no-cache');
    expect(first.headers.etag).toBeTruthy();
    const again = await get('/', { 'if-none-match': first.headers.etag });
    expect(again.status).toBe(304);
    expect(again.body.length).toBe(0);
  });

  it('sends the precompressed file when the browser accepts it', async () => {
    const gz = await get('/assets/main-abc123.js', { 'accept-encoding': 'gzip, br' });
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gz.headers.vary).toBe('Accept-Encoding');
    expect(gz.body.length).toBeLessThan(3000);

    const plain = await get('/assets/main-abc123.js');
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.body.toString()).toBe('console.log(1);'.repeat(200));
    // 压缩版和原版的 ETag 不同，缓存不会拿错
    expect(plain.headers.etag).not.toBe(gz.headers.etag);
  });

  it('other fixed-name files (gear art, stages) are cached for an hour', async () => {
    const r = await get('/equipment/helm.svg');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('public, max-age=3600');
    // 页面仍然每次确认
    expect((await get('/index.html')).headers['cache-control']).toBe('no-cache');
  });

  it('refuses paths outside the folder', async () => {
    expect((await get('/../package.json')).status).toBe(404);
    expect((await get('/%2e%2e/package.json')).status).toBe(404);
    expect((await get('/missing.js')).status).toBe(404);
  });
});
