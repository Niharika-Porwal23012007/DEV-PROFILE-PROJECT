import fs from 'fs';
import path from 'path';
import { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { config } from '../config';

type Row = Record<string, any>;

function resolveDbPath(): string {
  const raw = process.env.DATABASE_FILE || config.databaseFile;
  if (raw === ':memory:') return ':memory:';
  const abs = path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
  const dir = path.dirname(abs);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return abs;
}

const dbPath = resolveDbPath();
const sqlite = new DatabaseSync(dbPath);

// Enable foreign key cascades and safer concurrency for file-backed SQLite
sqlite.exec('PRAGMA foreign_keys = ON;');
if (dbPath !== ':memory:') {
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');
}

function normalizeParam(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') return value;
  if (value instanceof Uint8Array) return value;
  return String(value);
}

function toPlainRow<T = Row>(row: unknown): T | undefined {
  if (!row || typeof row !== 'object') return undefined;
  return { ...(row as Row) } as T;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT,
  github_id TEXT UNIQUE,
  github_username TEXT,
  github_token_enc TEXT,
  leetcode_username TEXT,
  linkedin_sub TEXT,
  api_key_hash TEXT,
  public_slug TEXT UNIQUE,
  is_public INTEGER NOT NULL DEFAULT 1,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS github_daily (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  commits INTEGER NOT NULL DEFAULT 0,
  prs INTEGER NOT NULL DEFAULT 0,
  issues INTEGER NOT NULL DEFAULT 0,
  repos_touched INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS github_repos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  repo_name TEXT NOT NULL,
  url TEXT,
  primary_language TEXT,
  languages_json TEXT NOT NULL DEFAULT '{}',
  stars INTEGER NOT NULL DEFAULT 0,
  pushed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, repo_name),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS leetcode_snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  easy INTEGER NOT NULL DEFAULT 0,
  medium INTEGER NOT NULL DEFAULT 0,
  hard INTEGER NOT NULL DEFAULT 0,
  topic_counts_json TEXT NOT NULL DEFAULT '{}',
  calendar_json TEXT NOT NULL DEFAULT '{}',
  sync_status TEXT NOT NULL DEFAULT 'success',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS leetcode_solved_problems (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  difficulty TEXT,
  topic_tags TEXT NOT NULL DEFAULT '[]',
  solved_at TEXT,
  struggled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, slug),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS coding_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project TEXT NOT NULL,
  repo_url TEXT,
  language TEXT NOT NULL,
  file TEXT,
  start_time TEXT NOT NULL,
  duration_sec INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS coding_daily (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  total_sec INTEGER NOT NULL DEFAULT 0,
  by_language_json TEXT NOT NULL DEFAULT '{}',
  by_project_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS problem_times (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  problem_slug TEXT NOT NULL,
  duration_sec INTEGER NOT NULL,
  felt_difficulty TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  problem_slug TEXT NOT NULL,
  due_date TEXT NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 3,
  done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  target_value REAL NOT NULL,
  period TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, type, period),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS daily_scores (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  consistency_score REAL NOT NULL DEFAULT 0,
  leetcode_pts REAL NOT NULL DEFAULT 0,
  github_pts REAL NOT NULL DEFAULT 0,
  coding_pts REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS problem_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  problem_slug TEXT NOT NULL,
  note_text TEXT NOT NULL DEFAULT '',
  pattern_tag TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, problem_slug),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS generated_posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  text TEXT NOT NULL,
  posted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  followed_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sync_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  run_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_coding_sessions_user_time ON coding_sessions(user_id, start_time);
CREATE INDEX IF NOT EXISTS idx_reviews_user_due ON reviews(user_id, done_at, due_date);
CREATE INDEX IF NOT EXISTS idx_sync_logs_user_source ON sync_logs(user_id, source, run_at);
CREATE INDEX IF NOT EXISTS idx_solved_problems_user_date ON leetcode_solved_problems(user_id, solved_at);
`;

let schemaInitialized = false;

export function initDatabase(): void {
  if (schemaInitialized) return;
  sqlite.exec(SCHEMA_SQL);
  // Safe additive migration for older SQLite files missing password_hash
  const userCols = sqlite.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some(c => c.name === 'password_hash')) {
    sqlite.exec('ALTER TABLE users ADD COLUMN password_hash TEXT;');
  }
  schemaInitialized = true;
}

// Initialize schema immediately on module import so scripts/tests can query right away
initDatabase();

export const db = {
  filePath: dbPath,
  pragma(str: string) {
    return sqlite.prepare(`PRAGMA ${str}`).all();
  },
  exec(sql: string) {
    sqlite.exec(sql);
  },
  transaction<T extends (...args: any[]) => any>(fn: T): T {
    return ((...args: any[]) => {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = fn(...args);
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure if SQLite already rolled back
        }
        throw err;
      }
    }) as T;
  },
  prepare(sql: string) {
    const stmt = sqlite.prepare(sql);
    return {
      get(...params: any[]): any {
        const bound = params.map(normalizeParam);
        return toPlainRow(stmt.get(...bound));
      },
      all(...params: any[]): any[] {
        const bound = params.map(normalizeParam);
        return (stmt.all(...bound) as unknown[]).map(row => toPlainRow(row) as Row);
      },
      run(...params: any[]): { changes: number; lastInsertRowid: number | bigint } {
        const bound = params.map(normalizeParam);
        const info = stmt.run(...bound);
        return {
          changes: Number(info.changes ?? 0),
          lastInsertRowid: info.lastInsertRowid
        };
      }
    };
  }
};
