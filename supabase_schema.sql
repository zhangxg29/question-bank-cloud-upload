-- ============================================
-- 我考·智能刷题系统 云端建表 SQL
-- 在 Supabase 后台 → SQL Editor → New query → 粘贴 → Run
-- ============================================

-- 1. 用户表（只用昵称登录，不要邮箱密码）
create table if not exists app_users (
  id bigint generated always as identity primary key,
  nickname text unique not null,
  created_at timestamptz default now()
);

-- 2. 做题进度（每用户每题一条记录）
create table if not exists user_progress (
  user_id bigint not null references app_users(id) on delete cascade,
  question_id text not null,           -- 前端题目ID，如 Q00001
  done boolean default true,
  correct boolean default false,
  updated_at timestamptz default now(),
  primary key (user_id, question_id)
);

-- 3. 收藏
create table if not exists user_favorites (
  user_id bigint not null references app_users(id) on delete cascade,
  question_id text not null,
  created_at timestamptz default now(),
  primary key (user_id, question_id)
);

-- 4. 考试成绩
create table if not exists exam_records (
  id bigint generated always as identity primary key,
  user_id bigint not null references app_users(id) on delete cascade,
  level text not null,
  score int not null,
  total_count int not null,
  right_count int not null,
  duration_sec int not null,
  created_at timestamptz default now()
);

-- 5. 关闭 RLS（内部工具，publishable key 直接读写；部门内用不暴露公网敏感数据）
alter table app_users disable row level security;
alter table user_progress disable row level security;
alter table user_favorites disable row level security;
alter table exam_records disable row level security;

-- 6. 建索引（按用户查进度用）
create index if not exists idx_progress_user on user_progress(user_id);
create index if not exists idx_fav_user on user_favorites(user_id);
create index if not exists idx_exam_user on exam_records(user_id);

-- 完成后在 Table Editor 里能看到 4 张新表：app_users / user_progress / user_favorites / exam_records
