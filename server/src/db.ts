import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true });
export const db = new DatabaseSync(path.join(config.dataDir, 'shadowing.db'));

db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,
  library TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  dir TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime INTEGER NOT NULL,
  probe TEXT,
  subtitles TEXT NOT NULL DEFAULT '[]',
  seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS videos_lib_dir ON videos(library, dir);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  avatar TEXT NOT NULL DEFAULT '',
  password TEXT,              -- scrypt "salt:hash"; NULL = no password
  is_admin INTEGER NOT NULL DEFAULT 0,
  libraries TEXT,             -- JSON array of allowed library names; NULL = all
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_key TEXT NOT NULL,
  position REAL NOT NULL DEFAULT 0,
  offset REAL NOT NULL DEFAULT 0,
  cue_index INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, video_key)
);
CREATE TABLE IF NOT EXISTS favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_key TEXT NOT NULL,
  video_name TEXT NOT NULL,
  cue_i INTEGER NOT NULL,
  start REAL NOT NULL,
  end REAL NOT NULL,
  en TEXT NOT NULL,
  zh TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, video_key, cue_i)
);
CREATE TABLE IF NOT EXISTS words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  word TEXT NOT NULL COLLATE NOCASE,
  phonetic TEXT NOT NULL DEFAULT '',
  translation TEXT NOT NULL DEFAULT '',
  context_en TEXT NOT NULL DEFAULT '',
  context_zh TEXT NOT NULL DEFAULT '',
  video_key TEXT NOT NULL DEFAULT '',
  video_name TEXT NOT NULL DEFAULT '',
  start REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, word)
);
CREATE TABLE IF NOT EXISTS libraries (
  name TEXT PRIMARY KEY,
  path TEXT NOT NULL,          -- absolute path inside the container, under NAS_DIR or MEDIA_DIR
  created_at INTEGER NOT NULL
);
PRAGMA foreign_keys = ON;
`);
