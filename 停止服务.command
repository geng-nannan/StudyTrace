#!/bin/bash
# ============================================================
#  StudyTrace — macOS 停止服务脚本
#  结束后端(3001)与前端(3000)进程
# ============================================================

cd "$(dirname "$0")" || exit 1

echo "============================================"
echo "  StudyTrace — 停止服务"
echo "============================================"
echo

stopped=0
kill_port() {
    local pids
    pids=$(lsof -ti :"$1" 2>/dev/null)
    if [ -n "$pids" ]; then
        echo "$pids" | xargs kill -9 2>/dev/null
        echo "[OK] 已停止端口 $1 上的进程 (PID: $pids)"
        stopped=1
    fi
}
kill_port 3001
kill_port 3000

if [ "$stopped" -eq 0 ]; then
    echo "[i] 没有正在运行的 StudyTrace 服务"
fi

echo
echo "完成。"
read -n 1 -s -r -p "按任意键关闭此窗口..."
