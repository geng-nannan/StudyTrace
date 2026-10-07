#!/bin/bash
# 轻量启动 StudyTrace 生产模式
# 不启动 Vite / nodemon，后端同时提供 API 和前端页面

set -euo pipefail

# pwd -P：下面的归属校验要跟 lsof 报出的进程工作目录（内核物理路径）比对，
# 带符号链接的目录下逻辑路径会比对不上，导致自己的服务反而停不掉（ST-AUD-016）
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
PROJECT_DIR="$SCRIPT_DIR"
LOG_DIR="$PROJECT_DIR/logs"
PID_FILE="$LOG_DIR/studytrace.pid"
PORT="${PORT:-3001}"
export PORT

if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  echo "[lightweight] PORT 必须是 1-65535 之间的数字。"
  exit 1
fi

mkdir -p "$LOG_DIR"

is_studytrace_process() {
  local pid="$1"
  local command
  local process_cwd
  command="$(ps -p "$pid" -o command= 2>/dev/null || true)"
  process_cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
  [[ "$command" == *"node src/index.js"* && "$process_cwd" == "$PROJECT_DIR/backend" ]]
}

smoke_check() {
  local base_url="http://127.0.0.1:$PORT"
  local index_html
  local entry_asset

  curl -fsS --noproxy '*' "$base_url/health" > /dev/null || return 1
  index_html="$(curl -fsS --noproxy '*' "$base_url/")" || return 1
  entry_asset="$(printf '%s\n' "$index_html" | sed -n 's/.*src="\([^"]*\/assets\/[^"]*\.js\)".*/\1/p' | head -n 1)"
  [ -n "$entry_asset" ] || return 1
  curl -fsS --noproxy '*' -H "Origin: http://localhost:$PORT" "$base_url$entry_asset" > /dev/null
}

open_page() {
  if [ "${STUDYTRACE_NO_OPEN:-0}" != "1" ]; then
    # 用 127.0.0.1 字面量而非 localhost：本机系统代理（如 NZL）可能无法处理
    # localhost 主机名，导致「页面能开、上传/接口 Failed to fetch」（2026-09-24 实例）
    open "http://127.0.0.1:$PORT"
  fi
}

# 检查是否已运行
if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE")"
  if [[ "$OLD_PID" =~ ^[0-9]+$ ]] && is_studytrace_process "$OLD_PID"; then
    if smoke_check; then
      echo "[lightweight] 服务已在运行且页面资源正常 (PID: $OLD_PID)"
      echo "[lightweight] 页面访问: http://127.0.0.1:$PORT"
      open_page
      exit 0
    fi

    echo "[lightweight] 已有服务未通过页面检查，正在安全重启..."
    kill -TERM "$OLD_PID" 2>/dev/null || true
    for _ in $(seq 1 10); do
      if ! ps -p "$OLD_PID" > /dev/null 2>&1; then
        break
      fi
      sleep 0.5
    done
    if ps -p "$OLD_PID" > /dev/null 2>&1; then
      echo "[lightweight] 原服务未能退出，PID 文件已保留，请先运行轻量停止。"
      exit 1
    fi
    rm -f "$PID_FILE"
  else
    echo "[lightweight] PID 文件残留，清理..."
    rm -f "$PID_FILE"
  fi
fi

# 检查端口
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | grep -q LISTEN; then
  echo "[lightweight] 端口 $PORT 已被占用，请先停止其他服务。"
  exit 1
fi

# 仅在构建缺失或前端源码更新后重建，平时启动不运行 Vite。
DIST_DIR="$PROJECT_DIR/frontend/dist"
DIST_INDEX="$DIST_DIR/index.html"
NEEDS_BUILD=false
if [ ! -f "$DIST_INDEX" ]; then
  NEEDS_BUILD=true
elif find \
  "$PROJECT_DIR/frontend/src" \
  "$PROJECT_DIR/frontend/public" \
  "$PROJECT_DIR/frontend/index.html" \
  "$PROJECT_DIR/frontend/package.json" \
  "$PROJECT_DIR/frontend/package-lock.json" \
  "$PROJECT_DIR/frontend/vite.config.js" \
  -type f -newer "$DIST_INDEX" -print -quit | grep -q .; then
  NEEDS_BUILD=true
fi

if [ "$NEEDS_BUILD" = true ]; then
  echo "[lightweight] 前端构建缺失或已过期，执行一次生产构建..."
  cd "$PROJECT_DIR"
  npm run build
fi

# 启动后端（生产模式）
cd "$PROJECT_DIR/backend"
echo "[lightweight] 启动 StudyTrace 后端服务..."
nohup env NODE_ENV=production node src/index.js \
  >> "$LOG_DIR/studytrace.log" 2>&1 < /dev/null &
PID=$!
echo "$PID" > "$PID_FILE"
echo "[lightweight] 进程已启动 (PID: $PID)，正在检查页面..."

READY=false
for _ in $(seq 1 30); do
  if smoke_check; then
    READY=true
    break
  fi
  if ! ps -p "$PID" > /dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

if [ "$READY" = true ]; then
  echo "[lightweight] 健康检查与入口资源检查均通过。"
  echo "[lightweight] 页面访问: http://127.0.0.1:$PORT"
  open_page
else
  echo "[lightweight] 服务未通过启动检查，请查看日志: $LOG_DIR/studytrace.log"
  if is_studytrace_process "$PID"; then
    kill -TERM "$PID" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
  exit 1
fi
