#!/bin/bash
# 轻量停止 StudyTrace 生产模式
# 只结束 StudyTrace 自己的进程

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
PID_FILE="$SCRIPT_DIR/logs/studytrace.pid"

if [ ! -f "$PID_FILE" ]; then
  echo "[lightweight] PID 文件不存在，服务可能未启动。"
  exit 0
fi

PID="$(cat "$PID_FILE")"
if ! [[ "$PID" =~ ^[0-9]+$ ]]; then
  echo "[lightweight] PID 文件内容无效，已清理。"
  rm -f "$PID_FILE"
  exit 0
fi

PROCESS_CWD="$(lsof -a -p "$PID" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
COMMAND="$(ps -p "$PID" -o command= 2>/dev/null || true)"

# 验证 PID 对应 StudyTrace 后端进程
if [[ "$COMMAND" == *"node src/index.js"* && "$PROCESS_CWD" == "$SCRIPT_DIR/backend" ]]; then
  echo "[lightweight] 向 PID $PID 发送 TERM 信号..."
  kill -TERM "$PID" 2>/dev/null || true

  # 等待退出
  for i in $(seq 1 10); do
    if ! ps -p "$PID" > /dev/null 2>&1; then
      break
    fi
    sleep 0.5
  done

  if ps -p "$PID" > /dev/null 2>&1; then
    echo "[lightweight] 进程未响应 TERM，PID 文件已保留，避免留下无法管理的孤儿进程。"
    exit 1
  else
    echo "[lightweight] 服务已停止。"
  fi
else
  echo "[lightweight] PID $PID 不是 StudyTrace 后端进程，跳过。"
fi

rm -f "$PID_FILE"
echo "[lightweight] PID 文件已清理。"
