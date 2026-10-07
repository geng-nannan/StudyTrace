#!/bin/bash
# ============================================================
#  StudyTrace — macOS 快速启动脚本
#  （对应 Windows 版 快速启动.bat，跳过依赖安装，直接启动）
# ============================================================

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh" >/dev/null 2>&1

cd "$(dirname "$0")" || exit 1
ROOT="$(pwd -P)"
mkdir -p "$ROOT/logs"

echo "============================================"
echo "  StudyTrace AI Launcher (macOS)"
echo "============================================"
echo

# ---- 检查后端 .env ----
if [ ! -f "$ROOT/backend/.env" ]; then
    echo "  [!] backend/.env 不存在！"
    echo "  请先执行：cp backend/.env.example backend/.env"
    echo "  然后编辑 backend/.env 填入 DeepSeek API Key"
    echo
    read -n 1 -s -r -p "按任意键退出..."
    exit 1
fi

# ---- 检查 Node.js ----
if ! command -v node >/dev/null 2>&1; then
    echo "[错误] 未检测到 Node.js，请先安装 Node.js 24（本项目仅在 Node v24.18.0 上实测，其他版本未验证）"
    read -n 1 -s -r -p "按任意键退出..."
    exit 1
fi

# ---- 端口占用检查（ST-AUD-016：只检查、只报错，不结束别人的进程）----
echo "[1/3] 检查端口占用..."
check_port() {
    local port="$1" name="$2" pids pid_list
    # 只取 LISTEN 状态的监听进程，避免把「连到该端口」的客户端也算进来
    pids=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | sort -u)
    if [ -n "$pids" ]; then
        pid_list=$(echo "$pids" | tr '\n' ',' | sed 's/,$//')
        echo "  [错误] 端口 $port 已被占用，${name}无法启动。占用进程："
        ps -p "$pid_list" -o pid=,user=,command= 2>/dev/null | sed 's/^/         /'
        echo "         本脚本不会自动结束这些进程（ST-AUD-016）。"
        echo "         若这是上次遗留的 StudyTrace 服务，请先双击「停止服务.command」。"
        read -n 1 -s -r -p "按任意键退出..."
        exit 1
    fi
}
check_port 3001 "后端"
check_port 3000 "前端"

# ---- 启动后端 ----
echo "[2/3] 启动后端 AI 服务 (端口 3001)..."
# 记录 PID（ST-AUD-016）：停止脚本据此只结束「能验证归属」的自身进程
(
    cd "$ROOT/backend" || exit 1
    nohup node src/index.js > "$ROOT/logs/backend.log" 2>&1 &
    echo $! > "$ROOT/logs/backend.pid"
)
sleep 3
echo "[OK] 后端已启动 (端口 3001)"

# ---- 启动前端 ----
echo "[3/3] 启动前端界面 (端口 3000)..."
# 优先直接调用本地 vite 可执行文件：PID 就是真实的服务进程（npx 会多一层包装进程）
(
    cd "$ROOT/frontend" || exit 1
    if [ -x "node_modules/.bin/vite" ]; then
        VITE_LAUNCH="node_modules/.bin/vite"
    else
        VITE_LAUNCH="npx vite"
    fi
    # shellcheck disable=SC2086
    nohup $VITE_LAUNCH --port 3000 > "$ROOT/logs/frontend.log" 2>&1 &
    echo $! > "$ROOT/logs/frontend.pid"
)

# ---- 等前端就绪后打开浏览器 ----
for i in $(seq 1 30); do
    if curl -sf --noproxy '*' -o /dev/null "http://127.0.0.1:3000" 2>/dev/null; then
        break
    fi
    sleep 1
done
echo "[OK] 前端已启动 (端口 3000)"

echo
open "http://127.0.0.1:3000"
echo "============================================"
echo "  全部完成！浏览器正在打开..."
echo "  地址: http://127.0.0.1:3000"
echo "============================================"
echo
echo "提示：关闭本窗口服务仍会继续运行；"
echo "停止服务请双击「停止服务.command」。"
read -n 1 -s -r -p "按任意键关闭此窗口..."
