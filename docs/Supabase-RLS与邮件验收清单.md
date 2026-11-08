# Supabase 线上 RLS 与真实邮件验收清单（2026-11-08）

状态：**未执行**。本文件只是操作清单与可复核 SQL；在楠完成操作并回填结果前，
「Supabase 线上 RLS」「真实邮件」在报告里一律保持「未验证」。

## 0. 前置事实（已核实于代码）

- 前端只用 anon key（VITE_SUPABASE_ANON_KEY），Service Role Key 不得出现在前端或仓库。
- 云模式后端用 Supabase 校验用户身份：GET `/auth/v1/user`，userId 只取响应体 id。
- 云 Supabase 用户默认无权访问 host 私有资源（/api/config/vault、/api/local-notes、/api/admin/diagnostics 全部 403），由 requireHostAdmin 闸门保证。
- 因此 RLS 的职责范围是**用户自己的云端数据表**：每个已登录用户只能读写自己 user_id 的行；跨用户必须被拒。

## 1. RLS 是否真的开启（只读核对）

在 Supabase SQL Editor 执行：

```sql
-- 1.1 列出所有 public 表及其 RLS 状态
select schemaname, tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;

-- 1.2 列出所有策略
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
```

判定：
- 任何承载用户数据的表 `rowsecurity = false` → 直接判失败，先开 RLS 再谈策略。
- 策略的 `qual`/`with_check` 必须包含 `auth.uid() = user_id`（或等价的 user_id 绑定），不能是 `true`。

## 2. 跨用户隔离实测（黑盒，用 anon key + 两个真实测试账号）

准备：两个专用测试账号 A、B（不要用真实学生数据）。各自登录后取 access_token。

```bash
# 用 A 的 token 写入一行（按项目实际表名/字段替换）
curl -s -X POST "$SUPABASE_URL/rest/v1/<table>" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_A" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d '{"user_id":"<A_UUID>","title":"rls-probe-A"}'

# 用 B 的 token 读 A 的数据：期望 [] 或 403，绝不能返回 rls-probe-A
curl -s "$SUPABASE_URL/rest/v1/<table>?title=eq.rls-probe-A" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $TOKEN_B"

# 用 B 的 token 更新/删除 A 的行：期望 0 行受影响或 403
# 用匿名（无 token）：期望 [] 或 401
```

同时用后端接口侧验证（云模式）：
1. A 登录后读取自己的数据成功。
2. B 用 A 的 id 构造请求 → 必须失败。
3. 无 token / 伪造 token → 401。
4. 普通云用户访问 /api/config/vault、/api/local-notes、/api/admin/diagnostics → 403。

## 3. 验收结果回填

| 项 | 期望 | 实际 | 结论 |
|---|---|---|---|
| public 表 rowsecurity | 全部 true | 待填 | 未验证 |
| 用户数据策略含 auth.uid() = user_id | 是 | 待填 | 未验证 |
| A 写 B 读 | 读不到 | 待填 | 未验证 |
| B 改/删 A 的行 | 0 行或 403 | 待填 | 未验证 |
| 匿名访问 | [] 或 401 | 待填 | 未验证 |
| 云用户访问 host 资源 | 403 | 待填 | 未验证 |

## 4. 真实邮件 7 步验收

见执行报告第五节；完成前 ST-P0-05 保持「部分闭合」。

## 5. 禁止事项
- 不得把 Service Role Key 放进前端、日志、截图或仓库。
- 不得用真实学生数据做探针；只用专用测试账号与合成数据。
- 不得为了打通链路关闭 leaked password protection 等安全策略；用合规测试密码。
