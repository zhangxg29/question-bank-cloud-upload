-- ============================================
-- 我考·智能刷题系统 上传题库建表 SQL
-- 在 Supabase 后台 → SQL Editor → New query → 粘贴 → Run
-- 仅需执行一次；执行后管理员上传的 Word 题目将写入此表
-- ============================================

create table if not exists custom_questions (
  id bigint generated always as identity primary key,
  qtype text not null,                 -- single 单选 / multiple 多选 / judge 判断 / blank 填空 / short 简答问答
  level text not null default 'common',-- common 公共基础，或 junior/middle/senior/technician/senior_tech
  stem text not null,                  -- 题干（填空为去掉答案后的纯文本）
  options jsonb,                       -- 选项 [{k,t}]，仅单选/多选
  answer text,                         -- 答案：判断 √/×，字母 B，多选 CD，填空多空用 ；连接
  parts jsonb,                         -- 填空分段 [{k:t/b,v}]
  source_file text,                    -- 来源 Word 文件名
  created_at timestamptz default now()
);

-- 关闭 RLS（与现有四表一致，publishable key 直接读写）
alter table custom_questions disable row level security;

-- 按题型、归属等级查询用
create index if not exists idx_custom_qtype on custom_questions(qtype);
create index if not exists idx_custom_level on custom_questions(level);

-- 完成后在 Table Editor 能看到新表 custom_questions
