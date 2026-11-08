# ST-REL-05 Supabase 邮件与 RLS 验收记录（2026-11-08）

状态：**未执行**（由楠操作；执行 AI 只提供清单与记录表）。本文件填完之前，G4/G5 保持未满足，发布结论只能是 NO-GO。

## A. 邮件与改密 7 步

前置（Dashboard）：
- Redirect URLs：http://127.0.0.1:3000/auth、http://localhost:3000/auth、http://127.0.0.1:3001/auth（正式域名确定后再加 https://<域名>/auth）
- Site URL 与主环境一致
- 密码策略：≥8 位且含字母和数字，不强制特殊字符；**不要为了联调关闭 leaked password protection**

| # | 步骤 | 期望 | 实际 | 结论 |
|---|---|---|---|---|
| 1 | /auth 提交忘记密码 | 出现已发送提示 | | |
| 2 | 点邮件链接 | 落到 /auth?reset=true 且出现「设置新密码」表单 | | |
| 3 | 设置合格新密码 | 成功提示 | | |
| 4 | 新密码登录 / 旧密码登录 | 新成功、旧失败 | | |
| 5 | 复用同一链接 | 显示失效 + 重发入口 | | |
| 6 | DevTools 检查 | 无密码明文、无 recovery token、无完整 callback URL、URL 已清理 | | |
| 7 | 记录环境 | 时间/浏览器/邮箱已打码 | | |

## B. RLS 双用户隔离（表：profiles、sync_log）

### B1. 线上状态核对（SQL Editor，只读）
```sql
SELECT relname, relrowsecurity FROM pg_class
WHERE relname IN ('profiles','sync_log') AND relkind='r';

SELECT tablename, policyname, cmd, qual, with_check
FROM pg_policies WHERE schemaname='public' AND tablename IN ('profiles','sync_log');

-- 检查是否存在计划外的 public 表
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' ORDER BY tablename;
```
期望：两张表 relrowsecurity=true；策略只有 Users own profile / Users own sync logs；qual 与 with_check 都是 auth.uid() = id / user_id。

### B2. 双账号黑盒（专用测试账号 A/B，不用真实学生数据）
| 检查 | 期望 | 实际 | 结论 |
|---|---|---|---|
| A 写自己的 profiles | 成功 | | |
| B 读 A 的 profiles | 0 行或 403 | | |
| B 改/删 A 的 profiles | 0 行或 403 | | |
| anon 读写 profiles | 0 行或 401 | | |
| A/B 对 sync_log 同上 | 互不可见 | | |
| 云用户访问 /api/config/vault、/api/local-notes、/api/admin/diagnostics | 403 | | |

## C. 证据与红线
- 截图必须隐去邮箱与 token；不得贴 Service Role Key。
- 任一条失败 → G4/G5 未满足 → 发布结论 NO-GO。
- 记录人：楠；时间：______