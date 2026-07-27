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
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id) VALUES (NEW.id);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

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
