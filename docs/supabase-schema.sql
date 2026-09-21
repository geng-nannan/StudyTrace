-- ============================================================
-- StudyTrace 云同步 Supabase SQL 初始化脚本
-- 在 Supabase SQL Editor 中执行此文件
-- ============================================================

-- 1. 用户画像表（关键统计数据全部存于此表）
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ DEFAULT now(),

  -- 用户画像
  name TEXT DEFAULT '',
  grade TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  motto TEXT DEFAULT '',

  -- 学习统计
  streak_current INT DEFAULT 0,
  streak_longest INT DEFAULT 0,
  streak_last_date DATE,
  streak_milestones JSONB DEFAULT '[]'::jsonb,
  study_time JSONB DEFAULT '{}'::jsonb,
  study_heatmap JSONB DEFAULT '{}'::jsonb,

  -- 每日目标
  review_target INT DEFAULT 20,
  pomodoro_target INT DEFAULT 4,
  note_target INT DEFAULT 1,
  new_cards_target INT DEFAULT 5,

  -- 成就
  unlocked_achievement_ids JSONB DEFAULT '[]'::jsonb,
  unlocked_achievements_list JSONB DEFAULT '[]'::jsonb,

  -- 番茄钟汇总
  pomodoro_summary JSONB DEFAULT '{}'::jsonb,

  -- 心流摘要
  flow_session_count INT DEFAULT 0,
  avg_flow_score REAL DEFAULT 0,

  -- 能量档案
  energy_profile JSONB DEFAULT '{}'::jsonb,

  -- 习惯强度
  habit_strength JSONB DEFAULT '{}'::jsonb,

  -- 考试统计
  total_papers INT DEFAULT 0,
  graded_papers INT DEFAULT 0,
  avg_score_rate REAL DEFAULT 0
);

-- 2. 启用 RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

-- 3. 用户只能读写自己的数据
DROP POLICY IF EXISTS "Users own profile" ON profiles;
CREATE POLICY "Users own profile"
  ON profiles
  FOR ALL
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 4. 自动创建 profile（注册时触发）
-- ST-SEC-006：SECURITY DEFINER 函数必须固定 search_path，
-- 防止 search path 劫持导致的对象解析攻击。
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id) VALUES (NEW.id);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 5. 索引
CREATE INDEX IF NOT EXISTS idx_profiles_updated_at ON profiles(updated_at);

-- 6. 同步日志表（可选，用于调试）
CREATE TABLE IF NOT EXISTS sync_log (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) NOT NULL,
  action TEXT NOT NULL,
  table_name TEXT,
  status TEXT DEFAULT 'ok',
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE sync_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users own sync logs" ON sync_log;
CREATE POLICY "Users own sync logs"
  ON sync_log
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_sync_log_user ON sync_log(user_id, created_at DESC);

-- ============================================================
-- 7. 线上 RLS 冒烟核验清单（ST-SEC-006）
-- 在 Supabase SQL Editor 中逐条执行，期望结果写在每条注释里。
-- 任何一条不符合期望 → 线上脚本与仓库不一致，禁止开放公网访问。
-- ============================================================

-- 7.1 两张表的 RLS 必须处于启用状态
-- 期望：各返回一行 relrowsecurity = true
SELECT relname, relrowsecurity FROM pg_class
WHERE relname IN ('profiles', 'sync_log') AND relkind = 'r';

-- 7.2 确认没有多余的宽松策略（期望只有 "Users own profile" / "Users own sync logs"）
SELECT tablename, policyname, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('profiles', 'sync_log');

-- 7.3 触发器函数已固定 search_path（期望 search_path 含 pg_catalog, public）
SELECT proname, proconfig, prosrc
FROM pg_proc
WHERE proname = 'handle_new_user';

-- 7.4 匿名角色对两表应无任何直接授权
-- 期望：返回 0 行
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'sync_log')
  AND grantee IN ('anon', 'public');

-- 7.5 模拟跨用户读取（以匿名身份）
-- 期望：返回 0 行（RLS 拦截，而非报错或返回他人数据）
SET LOCAL ROLE anon;
SELECT count(*) FROM public.profiles;  -- 期望 0
SELECT count(*) FROM public.sync_log;  -- 期望 0
RESET ROLE;
