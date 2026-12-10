#!/usr/bin/env bash
# 服务器端发布脚本：由 scripts/deploy.mjs 通过 ssh 的标准输入执行（不需要事先放到服务器上）。
#
# 目录结构（REMOTE_DIR 下）：
#   releases/<时间戳>/   每次发布一份完整代码（含本地打好的 dist/）
#   current -> releases/<最新>
#   shared/db.json       账户数据（默认位置，可用 DATA_FILE 指到别处），发布永远不碰它
#   shared/server.log    nohup 方式运行时的日志；shared/server.pid 进程号
#
# 环境变量：MODE(deploy|rollback|status) REMOTE_DIR PORT DATA_FILE PROC(auto|pm2|nohup) FREE_PORT KEEP
#           deploy 另需 STAMP TARBALL
set -euo pipefail

: "${MODE:?}" "${REMOTE_DIR:?}" "${PORT:?}" "${DATA_FILE:?}"
PROC="${PROC:-auto}"
FREE_PORT="${FREE_PORT:-0}"
KEEP="${KEEP:-3}"
NAME="bone-fighter-${PORT}"
SHARED="$REMOTE_DIR/shared"
PIDFILE="$SHARED/server.pid"
LOG="$SHARED/server.log"

# ssh 执行的是非交互 shell，不会读 .bashrc：把常见的用户级工具目录（pnpm / npm -g 自定义前缀 / ~/.local/bin）
# 补进 PATH，这样用 pnpm 或 npm 装在用户目录的 pm2 也能找到
for d in "${PNPM_HOME:-$HOME/.local/share/pnpm}" "$HOME/.npm-global/bin" "$HOME/.local/bin" "$HOME/bin" "$HOME/.yarn/bin"; do
  [ -d "$d" ] && case ":$PATH:" in *":$d:"*) ;; *) PATH="$d:$PATH" ;; esac
done
export PATH

say() { printf '[server] %s\n' "$*"; }
fail() { printf '[server] ✗ %s\n' "$*" >&2; exit 1; }

command -v node >/dev/null || fail "服务器上没有 node（需要 Node 18+）"
command -v npm >/dev/null || fail "服务器上没有 npm"
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 18 ] || fail "Node 版本太旧（$(node -v)），需要 18+"

mkdir -p "$REMOTE_DIR/releases" "$SHARED" "$(dirname "$DATA_FILE")"

use_pm2() {
  case "$PROC" in
    pm2) command -v pm2 >/dev/null || fail "配置了 process=pm2，但服务器上没有 pm2"; return 0 ;;
    nohup) return 1 ;;
    *) command -v pm2 >/dev/null ;;
  esac
}

port_pid() {
  # 谁在监听这个端口（拿不到就输出空）
  if command -v ss >/dev/null; then
    ss -ltnpH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true
  elif command -v lsof >/dev/null; then
    lsof -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -1 || true
  fi
}

port_busy() {
  node -e "const s=require('net').connect(${PORT},'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))"
}

stop_server() {
  if use_pm2; then
    pm2 delete "$NAME" >/dev/null 2>&1 || true
  fi
  if [ -f "$PIDFILE" ]; then
    local pid; pid=$(cat "$PIDFILE")
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
      kill -9 "$pid" 2>/dev/null || true
    fi
    rm -f "$PIDFILE"
  fi
  # 端口还被别的进程占着（例如以前手动开的 npm run dev）
  if port_busy; then
    local other; other=$(port_pid)
    if [ "$FREE_PORT" = "1" ]; then
      say "端口 $PORT 被其他进程占用（pid ${other:-未知}），按配置 freePort=true 结束它"
      if [ -n "$other" ]; then kill "$other" 2>/dev/null || true; sleep 1; kill -9 "$other" 2>/dev/null || true
      elif command -v fuser >/dev/null; then fuser -k "$PORT/tcp" || true; sleep 1
      fi
      port_busy && fail "端口 $PORT 还是被占用，结束不掉（可能是别的用户的进程）"
    else
      fail "端口 $PORT 被其他进程占用（pid ${other:-未知}，可能是之前手动开的 npm run dev）。先停掉它，或在 deploy.config.json 里设 \"freePort\": true"
    fi
  fi
}

start_server() {
  local dir; dir=$(readlink -f "$REMOTE_DIR/current")
  cd "$dir"
  if use_pm2; then
    PORT="$PORT" DATA_FILE="$DATA_FILE" ADMINS="${ADMINS:-}" pm2 start server/server.mjs --name "$NAME" --update-env --time >/dev/null
    pm2 save >/dev/null 2>&1 || true
    say "已用 pm2 启动（$NAME）"
  else
    PORT="$PORT" DATA_FILE="$DATA_FILE" ADMINS="${ADMINS:-}" nohup node server/server.mjs >>"$LOG" 2>&1 &
    echo $! >"$PIDFILE"
    say "已用 nohup 启动（pid $(cat "$PIDFILE")，日志 $LOG）"
  fi
}

healthy() {
  for _ in $(seq 1 40); do
    if node -e "fetch('http://127.0.0.1:${PORT}/').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then return 0; fi
    sleep 0.25
  done
  return 1
}

show_log() {
  if use_pm2; then pm2 logs "$NAME" --lines 30 --nostream 2>/dev/null || true
  elif [ -f "$LOG" ]; then tail -n 30 "$LOG"; fi
}

previous_release() {
  local cur; cur=$(readlink -f "$REMOTE_DIR/current" 2>/dev/null || true)
  ls -1d "$REMOTE_DIR"/releases/*/ 2>/dev/null | sed 's#/$##' | sort | grep -vxF "${cur:-none}" | tail -n 1 || true
}

case "$MODE" in
  status)
    cur=$(readlink -f "$REMOTE_DIR/current" 2>/dev/null || echo '（还没发布过）')
    say "当前版本：$cur"
    [ -f "$cur/VERSION.json" ] && { cat "$cur/VERSION.json"; echo; }
    say "所有版本："; ls -1 "$REMOTE_DIR/releases" 2>/dev/null || true
    say "数据文件：$DATA_FILE $( [ -f "$DATA_FILE" ] && echo "($(du -h "$DATA_FILE" | cut -f1))" || echo '(还没有)')"
    if port_busy; then say "端口 $PORT：在监听"; else say "端口 $PORT：没有在监听"; fi
    say "最近日志："; show_log
    ;;

  rollback)
    prev=$(previous_release)
    [ -n "$prev" ] || fail "没有可以回退的旧版本"
    stop_server
    ln -sfn "$prev" "$REMOTE_DIR/current"
    start_server
    healthy || { show_log; fail "回退后启动失败"; }
    say "✓ 已回退到 $(basename "$prev")"
    ;;

  deploy)
    : "${STAMP:?}" "${TARBALL:?}"
    rel="$REMOTE_DIR/releases/$STAMP"
    prev=$(readlink -f "$REMOTE_DIR/current" 2>/dev/null || true)
    mkdir -p "$rel"
    tar -xzf "$TARBALL" -C "$rel"
    rm -f "$TARBALL"
    say "解包到 $rel"

    # 依赖：package-lock 没变就直接复用上一版的 node_modules（硬链接，几乎不占空间）
    if [ -n "$prev" ] && [ -d "$prev/node_modules" ] && cmp -s "$prev/package-lock.json" "$rel/package-lock.json"; then
      cp -al "$prev/node_modules" "$rel/node_modules" 2>/dev/null || cp -a "$prev/node_modules" "$rel/node_modules"
      say "依赖没变，复用上一版的 node_modules"
    else
      say "安装依赖（npm ci）…"
      (cd "$rel" && npm ci --no-audit --no-fund --loglevel=error)
    fi
    [ -f "$rel/dist/index.html" ] || (cd "$rel" && npm run build)

    # 旧版本带哈希的脚本留在新版里：CDN 或浏览器手里还有旧页面时，它引用的旧文件照样能下载，
    # 不会白屏。从服务器上留着的各个旧版本里取，保留原修改时间，超过 7 天的不再往下带，免得越积越多
    if [ -d "$rel/dist/assets" ]; then
      kept=0
      for old in "$REMOTE_DIR"/releases/*/dist/assets; do
        [ "$old" = "$rel/dist/assets" ] && continue
        while IFS= read -r f; do
          name=$(basename "$f")
          [ -e "$rel/dist/assets/$name" ] || { cp -p "$f" "$rel/dist/assets/$name"; kept=$((kept + 1)); }
        done < <(find "$old" -maxdepth 1 -type f -mtime -7)
      done
      if [ "$kept" -gt 0 ]; then say "保留旧版本的 $kept 个脚本文件（给还在用旧页面的 CDN / 浏览器）"; fi
    fi

    stop_server
    ln -sfn "$rel" "$REMOTE_DIR/current"
    start_server
    if ! healthy; then
      say "新版本启动失败，日志："; show_log
      if [ -n "$prev" ]; then
        stop_server; ln -sfn "$prev" "$REMOTE_DIR/current"; start_server
        healthy && say "已自动回退到上一版 $(basename "$prev")" || say "回退后也没起来，请登录服务器检查"
      fi
      fail "发布失败"
    fi
    say "✓ 新版本在 $PORT 端口运行：$(basename "$rel")"

    # 只保留最近 KEEP 个版本
    ls -1d "$REMOTE_DIR"/releases/*/ | sed 's#/$##' | sort | head -n -"$KEEP" | while read -r old; do
      [ "$old" = "$(readlink -f "$REMOTE_DIR/current")" ] || rm -rf "$old"
    done
    ;;

  *) fail "未知 MODE：$MODE" ;;
esac
