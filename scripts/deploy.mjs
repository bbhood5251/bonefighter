// 发布工具：把当前工作区打包上传到服务器，用 server/server.mjs 在指定端口（默认 5173）上提供
// 游戏页面 + 账户接口 + 联机中继。
//
// 用法：
//   npm run deploy                 测试 → 打包 → 上传 → 服务器安装依赖并重启 → 健康检查
//   npm run deploy -- --skip-tests 跳过本地测试（仍会类型检查 + 打包）
//   npm run deploy -- --dry-run    只在本地打包，打印将要执行的远程命令，不连服务器
//   npm run deploy -- --status     看服务器上当前版本、进程和最近日志
//   npm run deploy -- --rollback   切回上一个版本并重启
//
// 配置：项目根目录的 deploy.config.json（不进 git），模板见 deploy.config.example.json，说明见 docs/DEVELOPMENT.md「发布」。
// 只用 SSH 密钥登录（BatchMode），需要密码时会直接失败而不是卡住。

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');

function die(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

function run(cmd, argv, opts = {}) {
  const shown = [cmd, ...argv].map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ');
  console.log(`$ ${shown}`);
  const stdio = opts.capture ? ['ignore', 'pipe', 'inherit'] : opts.input !== undefined ? ['pipe', 'inherit', 'inherit'] : 'inherit';
  // npm 在 Windows 上是 .cmd，需要经过 shell；这时把整条命令拼成一个字符串（参数都是我们自己写的常量）
  const r = opts.shell
    ? spawnSync(shown, { cwd: root, stdio, shell: true, input: opts.input })
    : spawnSync(cmd, argv, { cwd: root, stdio, input: opts.input });
  if (r.error) die(`运行 ${cmd} 失败：${r.error.message}`);
  if (r.status !== 0 && !opts.allowFail) die(`${cmd} 退出码 ${r.status}`);
  return opts.capture ? String(r.stdout) : '';
}

// ---------------------------------------------------------------- 配置

function loadConfig() {
  const file = join(root, 'deploy.config.json');
  if (!existsSync(file)) {
    die('没有 deploy.config.json。复制 deploy.config.example.json 为 deploy.config.json，填上服务器信息（见 docs/DEVELOPMENT.md「发布」）');
  }
  let c;
  try {
    c = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    die(`deploy.config.json 不是合法的 JSON：${e.message}`);
  }
  for (const k of ['host', 'user', 'remoteDir']) if (!c[k] || String(c[k]).includes('your.server')) die(`deploy.config.json 里的 ${k} 还没填`);
  if (!String(c.remoteDir).startsWith('/')) die('remoteDir 要写服务器上的绝对路径，例如 /home/ubuntu/bone-fighter');
  const port = Number(c.port ?? 5173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) die('port 不对');
  const id = c.identityFile ? String(c.identityFile).replace(/^~(?=[\\/])/, homedir()) : '';
  if (id && !existsSync(id)) die(`找不到 SSH 私钥 ${id}`);
  return {
    host: String(c.host),
    user: String(c.user),
    sshPort: Number(c.sshPort ?? 22),
    identityFile: id,
    remoteDir: String(c.remoteDir).replace(/\/+$/, ''),
    port,
    dataFile: c.dataFile ? String(c.dataFile) : '',
    // 管理员用户名：能在线替换内置装备的图（见 docs/gear-assets.md）
    admins: (Array.isArray(c.admins) ? c.admins : []).map(String).filter((n) => /^[\p{L}\p{N}_]{2,16}$/u.test(n)),
    process: ['auto', 'pm2', 'nohup'].includes(c.process) ? c.process : 'auto',
    freePort: !!c.freePort,
    keepReleases: Math.max(2, Number(c.keepReleases ?? 3)),
    publicUrl: c.publicUrl ? String(c.publicUrl) : `http://${c.host}:${port}/`,
  };
}

// ---------------------------------------------------------------- SSH

function sshBase(c) {
  const o = ['-p', String(c.sshPort), '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15'];
  if (c.identityFile) o.push('-i', c.identityFile);
  return o;
}
const target = (c) => `${c.user}@${c.host}`;

/** 远程环境变量（只含我们自己生成/校验过的值，用单引号转义） */
function envLine(vars) {
  const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
  return Object.entries(vars)
    .map(([k, v]) => `${k}=${q(v)}`)
    .join(' ');
}

function remote(c, mode, extra = {}) {
  const env = envLine({
    MODE: mode,
    REMOTE_DIR: c.remoteDir,
    PORT: c.port,
    DATA_FILE: c.dataFile || `${c.remoteDir}/shared/db.json`,
    ADMINS: c.admins.join(','),
    PROC: c.process,
    FREE_PORT: c.freePort ? 1 : 0,
    KEEP: c.keepReleases,
    ...extra,
  });
  const script = readFileSync(join(root, 'scripts', 'remote-deploy.sh'), 'utf8');
  // 远程脚本从标准输入传过去，不用先上传
  const cmd = `${env} bash -s`;
  if (DRY) {
    console.log(`\n[dry-run] ssh ${target(c)} "${cmd}" < scripts/remote-deploy.sh`);
    return;
  }
  run('ssh', [...sshBase(c), target(c), cmd], { input: script.replace(/\r\n/g, '\n') });
}

// ---------------------------------------------------------------- 打包

function gitInfo() {
  const commit = run('git', ['rev-parse', '--short', 'HEAD'], { capture: true }).trim();
  const dirty = run('git', ['status', '--porcelain'], { capture: true }).trim();
  return { commit, dirty };
}

function pack() {
  // 工作区里所有被跟踪 + 未被忽略的新文件（所见即所发），再加上本地打好的 dist/
  const files = run('git', ['ls-files', '-co', '--exclude-standard'], { capture: true })
    .split('\n')
    .map((s) => s.trim())
    .filter((f) => f && existsSync(join(root, f)) && statSync(join(root, f)).isFile())
    .filter((f) => !f.startsWith('deploy.config.json'));
  if (!existsSync(join(root, 'dist', 'index.html'))) die('dist/ 没有打包结果');
  const dir = mkdtempSync(join(tmpdir(), 'bf-deploy-'));
  const list = join(dir, 'files.txt');
  writeFileSync(list, [...files, 'dist', 'VERSION.json'].join('\n'));
  const tgz = join(dir, 'release.tgz');
  // Windows 自带的 tar（bsdtar）和 Git 的 GNU tar 都支持 -T；--force-local 防止 GNU tar 把 C: 当成远程主机
  const tarArgs = ['-czf', tgz, '-T', list];
  const gnu = run('tar', ['--version'], { capture: true }).includes('GNU');
  run('tar', gnu ? ['--force-local', ...tarArgs] : tarArgs);
  return { dir, tgz, count: files.length };
}

// ---------------------------------------------------------------- 主流程

async function health(url) {
  for (let i = 0; i < 10; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (r.ok) return r.status;
    } catch {
      /* 再试 */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return 0;
}

async function main() {
  const c = loadConfig();
  console.log(`目标：${target(c)}:${c.remoteDir}  →  端口 ${c.port}`);

  if (args.has('--status')) return remote(c, 'status');
  if (args.has('--rollback')) {
    remote(c, 'rollback');
    if (!DRY) console.log(`\n外网检查 ${c.publicUrl}：${(await health(c.publicUrl)) || '连不上（可能是防火墙没放行端口）'}`);
    return;
  }

  const { commit, dirty } = gitInfo();
  if (dirty) console.log(`\n注意：工作区有未提交的改动，会按当前文件原样发布：\n${dirty}\n`);

  if (!args.has('--skip-tests')) run('npm', ['test'], { shell: true });
  run('npm', ['run', 'build'], { shell: true });

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  writeFileSync(join(root, 'VERSION.json'), JSON.stringify({ commit, dirty: !!dirty, built: new Date().toISOString(), release: stamp }, null, 2));
  const { dir, tgz, count } = pack();
  rmSync(join(root, 'VERSION.json'));
  console.log(`打包了 ${count} 个文件 + dist/：${(statSync(tgz).size / 1024 / 1024).toFixed(2)} MB`);

  const remoteTgz = `/tmp/bf-release-${stamp}.tgz`;
  try {
    if (DRY) {
      console.log(`\n[dry-run] scp ${tgz} ${target(c)}:${remoteTgz}`);
    } else {
      run('scp', [...sshBase(c).map((a) => (a === '-p' ? '-P' : a)), tgz, `${target(c)}:${remoteTgz}`]);
    }
    remote(c, 'deploy', { STAMP: stamp, TARBALL: remoteTgz });
  } finally {
    if (!DRY) rmSync(dir, { recursive: true, force: true });
  }

  if (DRY) return console.log(`\n[dry-run] 完成，没有连接服务器。打好的包留在 ${tgz}，可以自己检查`);
  const status = await health(c.publicUrl);
  console.log(
    status
      ? `\n✓ 已发布 ${commit}${dirty ? '（含未提交改动）' : ''} → ${c.publicUrl}`
      : `\n⚠ 服务器上已经启动，但从这里访问 ${c.publicUrl} 失败：检查云服务器安全组 / 防火墙是否放行 ${c.port} 端口`,
  );
}

main().catch((e) => die(e.stack || String(e)));
