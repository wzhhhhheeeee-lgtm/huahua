-- 滑滑窗 · 账号、进度、会话与审计日志数据库建表脚本（SQLite）
-- 统一使用 snake_case 命名与外键级联；所有业务查询必须使用 ? 参数化占位符。

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('player', 'admin')),
  password_hash TEXT NOT NULL,
  phone TEXT,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  created_at INTEGER NOT NULL,
  progress_updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS user_progress (
  user_id TEXT PRIMARY KEY,
  completed_levels_json TEXT NOT NULL DEFAULT '[]',
  best_shards_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  action TEXT NOT NULL,
  actor_id TEXT,
  actor_role TEXT CHECK (actor_role IS NULL OR actor_role IN ('player', 'admin')),
  target_id TEXT,
  detail TEXT NOT NULL,
  status INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users (username_lower);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_ts ON audit_logs (ts DESC);
