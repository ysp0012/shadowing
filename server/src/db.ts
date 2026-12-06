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
`);
