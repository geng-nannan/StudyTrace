#!/bin/bash
# ============================================================
#  StudyTrace — macOS 停止服务脚本
#  只停止「能验证归属」的自身进程（ST-AUD-016）：
#    1. 优先使用启动脚本记录的 PID 文件（logs/backend.pid / logs/frontend.pid）
#    2. PID 文件缺失或失配时，回退到端口上的 LISTEN 进程，但仍要求归属校验通过
#    3. 归属校验 = 进程工作目录 + 命令行特征「同时」匹配
#    4. 一律先 TERM、等待退出，只有超时才升级为 KILL
#  校验不通过的进程（例如别的程序恰好占用了 3000/3001）一律拒绝终止，只打印提示。
# ============================================================

cd "$(dirname "$0")" || exit 1
# 用物理路径（pwd -P）：校验归属时要比对 lsof 报出的进程工作目录，
# 那个路径是内核里的物理路径，带符号链接的目录（如 /tmp、iCloud 同步盘）下
# 逻辑路径会永远比对不上，导致自己的服务反而停不掉。
ROOT="$(pwd -P)"
LOG_DIR="$ROOT/logs"

# 服务表：端口|名称|PID 文件|期望工作目录|命令行特征
# 前端的命令行特征用「vite」而不是「--port 3000」：vite.config.js 已把 server.port
# 固定为 3000，用 `npm run dev`（不带 --port）起的前端同样要能被停掉。
SERVICES=(
    "3001|后端|$LOG_DIR/backend.pid|$ROOT/backend|node src/index.js"
    "3000|前端|$LOG_DIR/frontend.pid|$ROOT/frontend|vite"
)

# ---- 归属校验：工作目录 + 命令行同时匹配，才算「本项目的进程」----
is_owned() {
    local pid="$1" want_cwd="$2" want_cmd="$3" cmd cwd
    ps -p "$pid" >/dev/null 2>&1 || return 1
    cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
    if [ -z "$cmd" ] || [ -z "$cwd" ]; then
        return 1
    fi
    [ "$cwd" = "$want_cwd" ] || return 1
    # 同目录下的测试/构建/语法检查进程即使关键字命中也不是服务，一律不动
    case "$cmd" in
        *vitest*|*"vite build"*|*"vite preview"*|*"node --check"*|*"npm run"*) return 1 ;;
    esac
    case "$cmd" in
        *"$want_cmd"*) return 0 ;;
        *) return 1 ;;
    esac
}

# ---- 端口上的监听进程（只取 LISTEN 状态，客户端连接不进入候选）----
listen_pids() {
    lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null | sort -u
}

# ---- 先 TERM，等待退出，超时才 KILL ----
terminate_owned() {
    local pid="$1"
    kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
        ps -p "$pid" >/dev/null 2>&1 || return 0
        sleep 0.5
    done
    echo "        PID $pid 未响应 TERM，升级为 KILL"
    kill -KILL "$pid" 2>/dev/null || true
    sleep 0.5
    ps -p "$pid" >/dev/null 2>&1 && return 1
    return 0
}

stop_service() {
    local port="$1" name="$2" pid_file="$3" want_cwd="$4" want_cmd="$5"
    local candidates="" seen=" " pid pids recorded="" stopped=0 refused=0

    # 1) 启动脚本记录的 PID
    if [ -f "$pid_file" ]; then
        recorded="$(cat "$pid_file" 2>/dev/null)"
        if [[ "$recorded" =~ ^[0-9]+$ ]]; then
            candidates="$recorded"
        else
            echo "[i] ${name}：PID 文件内容无效，已清理（${pid_file}）"
            rm -f "$pid_file"
            recorded=""
        fi
    fi

    # 2) 回退：端口上的 LISTEN 进程（仍要过归属校验才动手）
    pids="$(listen_pids "$port")"
    [ -n "$pids" ] && candidates="$candidates $pids"

    for pid in $candidates; do
        case "$seen" in
            *" $pid "*) continue ;;
        esac
        seen="$seen$pid "
        ps -p "$pid" >/dev/null 2>&1 || continue

        if ! is_owned "$pid" "$want_cwd" "$want_cmd"; then
            echo "[!] 拒绝终止 PID ${pid}：工作目录/命令行不匹配，它不是本项目已验证归属的${name}进程。"
            echo "    端口 $port 可能被其他程序占用，请自行确认后处理——本脚本不会动它。"
            refused=1
            continue
        fi

        echo "[*] 停止$name (PID: $pid)..."
        if terminate_owned "$pid"; then
            echo "[OK] 已停止$name (PID: $pid)"
            stopped=1
            if [ -n "$recorded" ] && [ "$pid" = "$recorded" ]; then
                rm -f "$pid_file"
                recorded=""
            fi
        else
            echo "[!] PID $pid 仍未退出，请手动处理（PID 文件已保留）"
        fi
    done

    if [ "$stopped" -eq 0 ] && [ "$refused" -eq 0 ]; then
        echo "[i] ${name}（端口 ${port}）没有正在运行的服务"
    fi
    # 收尾复查：端口仍被监听 = 有守护进程（如 nodemon）重新拉起，或占用者不属于本项目
    pids="$(listen_pids "$port")"
    if [ -n "$pids" ]; then
        echo "[!] 端口 ${port} 仍在监听（PID: $(echo "$pids" | tr '\n' ' ')）——可能是 nodemon 之类的守护进程重新拉起，或占用者不属于本项目。"
    fi
    # 记录的进程已经不存在 → 清理残留 PID 文件
    if [ -n "$recorded" ] && ! ps -p "$recorded" >/dev/null 2>&1; then
        rm -f "$pid_file"
    fi
}

echo "============================================"
echo "  StudyTrace — 停止服务"
echo "  （只停止能验证归属的自身进程）"
echo "============================================"
echo

for entry in "${SERVICES[@]}"; do
    IFS='|' read -r s_port s_name s_pid s_cwd s_cmd <<< "$entry"
    stop_service "$s_port" "$s_name" "$s_pid" "$s_cwd" "$s_cmd"
done

echo
echo "完成。"
read -n 1 -s -r -p "按任意键关闭此窗口..."
