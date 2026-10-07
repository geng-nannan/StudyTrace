#!/bin/bash
# ============================================================
#  StudyTrace 智慧知识库 — macOS 完整启动脚本
#  （对应 Windows 版 start.bat）
#  双击即可运行：Node 检查 → 依赖安装 → 启动前后端 → 打开浏览器
# ============================================================

# ---- 从访达双击启动时 PATH 很干净，需要补全常见 Node 安装路径 ----
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh" >/dev/null 2>&1

cd "$(dirname "$0")" || exit 1
ROOT="$(pwd -P)"
mkdir -p "$ROOT/logs"

echo "============================================"
echo "  StudyTrace 智慧知识库"
echo "  AI 驱动的自适应学习系统"
echo "============================================"
echo

# ---- 检查 Node.js ----
if ! command -v node >/dev/null 2>&1; then
    echo "[错误] 未检测到 Node.js，请先安装 Node.js 24（本项目仅在 Node v24.18.0 上实测，其他版本未验证）"
    echo "下载地址：https://nodejs.org/  或执行：brew install node"
    read -n 1 -s -r -p "按任意键退出..."
    exit 1
fi
echo "[OK] Node.js 已就绪 ($(node --version))"

# ---- 检查后端 .env 配置 ----
if [ ! -f "$ROOT/backend/.env" ] && [ -f "$ROOT/backend/.env.example" ]; then
    echo "[!] 未找到 backend/.env，自动从 .env.example 创建..."
    cp "$ROOT/backend/.env.example" "$ROOT/backend/.env"
    echo "[OK] 已创建 backend/.env，如需 AI 功能请编辑并填入 DEEPSEEK_API_KEY"
fi

# ---- 安装依赖（已安装则跳过，强制重装可执行：FORCE_INSTALL=1 ./start.command）----
echo
echo "[*] 检查依赖（首次运行约需 1-2 分钟）..."
echo
install_deps() {
    local dir="$1" name="$2"
    if [ ! -d "$dir/node_modules" ] || [ "$FORCE_INSTALL" = "1" ]; then
        echo "--- 安装${name}依赖 ---"
        (cd "$dir" && npm install --no-audit --no-fund) || {
            echo "[错误] ${name}依赖安装失败，请检查网络后重试"
            read -n 1 -s -r -p "按任意键退出..."
            exit 1
        }
    else
        echo "[OK] ${name}依赖已就绪，跳过安装"
    fi
}
install_deps "$ROOT"         "根目录"
install_deps "$ROOT/frontend" "前端"
install_deps "$ROOT/backend"  "后端"

# ---- 端口占用检查（ST-AUD-016）----
# 只检查、只报错，不再结束任何进程：按端口强杀会误伤恰好占用该端口的其他程序。
# 归属明确的旧服务请用「停止服务.command」停止（那里有工作目录 + 命令行双重校验）。
check_port() {
    local port="$1" name="$2" pids pid_list
    # 只取 LISTEN 状态的监听进程，避免把「连到该端口」的客户端也算进来
    pids=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null | sort -u)
    if [ -n "$pids" ]; then
        pid_list=$(echo "$pids" | tr '\n' ',' | sed 's/,$//')
        echo "[错误] 端口 $port 已被占用，${name}无法启动。占用进程："
        ps -p "$pid_list" -o pid=,user=,command= 2>/dev/null | sed 's/^/         /'
        echo "        本脚本不会自动结束这些进程（ST-AUD-016）。"
        echo "        若这是上次遗留的 StudyTrace 服务，请先双击「停止服务.command」。"
        read -n 1 -s -r -p "按任意键退出..."
        exit 1
    fi
}
check_port 3001 "后端"
check_port 3000 "前端"

echo
echo "============================================"
echo "  启动服务"
echo "  前端: http://127.0.0.1:3000"
echo "  后端: http://127.0.0.1:3001"
echo "============================================"
echo

# ---- 后台启动后端 ----
# 记录 PID（ST-AUD-016）：停止脚本据此只结束「能验证归属」的自身进程
(
    cd "$ROOT/backend" || exit 1
    nohup node src/index.js > "$ROOT/logs/backend.log" 2>&1 &
    echo $! > "$ROOT/logs/backend.pid"
)
echo "[OK] 后端启动中 (端口 3001)，日志: logs/backend.log"
sleep 2

# ---- 后台启动前端 ----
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
echo "[OK] 前端启动中 (端口 3000)，日志: logs/frontend.log"

# ---- 等前端就绪后打开浏览器 ----
for i in $(seq 1 30); do
    if curl -sf --noproxy '*' -o /dev/null "http://127.0.0.1:3000" 2>/dev/null; then
        break
    fi
    sleep 1
done

open "http://127.0.0.1:3000"
echo "[OK] 浏览器即将打开！"
echo
echo "提示：关闭本窗口不会影响服务运行。"
echo "如需停止服务，双击运行「停止服务.command」。"
read -n 1 -s -r -p "按任意键退出此窗口..."
