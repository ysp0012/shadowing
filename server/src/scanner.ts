import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, SUB_EXTS, VIDEO_EXTS } from './config.js';
import { db } from './db.js';
import { probe, textSubtitleStreams, type ProbeResult } from './probe.js';
import { langFromName, langFromTag, type SubTrack } from './subtitles/tracks.js';

const SKIP_DIRS = /^(\.|@eaDir$|#recycle$|\$RECYCLE\.BIN$|lost\+found$)/i;
const SUB_DIRS = new Set(['subs', 'sub', 'subtitles', '字幕']);

export const videoId = (library: string, rel: string) =>
  crypto.createHash('sha1').update(`${library}/${rel}`).digest('hex').slice(0, 16);

export interface LibraryInfo { name: string; root: string; source: 'ui' | 'mount' }

/**
 * Video libraries: the folders the admin picked in the web UI, plus every sub-folder
 * of MEDIA_DIR (folders mounted one by one in docker-compose).
 */
export async function libraryInfos(): Promise<LibraryInfo[]> {
  const fromDb = (db.prepare('SELECT name, path FROM libraries ORDER BY created_at').all() as { name: string; path: string }[])
    .map((r) => ({ name: r.name, root: r.path, source: 'ui' as const }));
  let mounted: LibraryInfo[] = [];
  try {
    const ents = await fs.readdir(config.mediaDir, { withFileTypes: true });
    mounted = ents.filter((e) => e.isDirectory() && !SKIP_DIRS.test(e.name))
      .map((e) => ({ name: e.name, root: path.join(config.mediaDir, e.name), source: 'mount' as const }));
  } catch { /* no MEDIA_DIR */ }
  const names = new Set(fromDb.map((l) => l.name));
  return [...fromDb, ...mounted.filter((l) => !names.has(l.name))].sort((a, b) => a.name.localeCompare(b.name, 'zh'));
}

export async function listLibraries(): Promise<string[]> {
  return (await libraryInfos()).map((l) => l.name);
}

const rootCache = new Map<string, string>();
/** Folder of a library on disk, or undefined if it no longer exists. */
export function libraryRoot(name: string): string | undefined {
  return rootCache.get(name);
}
export async function refreshRoots() {
  rootCache.clear();
  for (const l of await libraryInfos()) rootCache.set(l.name, l.root);
}

interface DirEntry { videos: string[]; subs: string[] }

async function walk(root: string, rel: string, out: Map<string, DirEntry>) {
  let ents;
  try {
    ents = await fs.readdir(path.join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  const entry: DirEntry = { videos: [], subs: [] };
  for (const e of ents) {
    if (SKIP_DIRS.test(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (SUB_DIRS.has(e.name.toLowerCase())) {
        const inner = await fs.readdir(path.join(root, r)).catch(() => [] as string[]);
        for (const f of inner) if (SUB_EXTS.has(path.extname(f).toLowerCase())) entry.subs.push(`${r}/${f}`);
      } else {
        await walk(root, r, out);
      }
    } else if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (VIDEO_EXTS.has(ext)) entry.videos.push(r);
      else if (SUB_EXTS.has(ext)) entry.subs.push(r);
    }
  }
  if (entry.videos.length) out.set(rel, entry);
}

const stem = (p: string) => path.basename(p, path.extname(p));

/** External subtitles that belong to a video: same name prefix, or the only video in its folder. */
export function matchSubs(video: string, entry: DirEntry): SubTrack[] {
  const vs = stem(video).toLowerCase();
  const only = entry.videos.length === 1;
  return entry.subs
    .filter((s) => only || stem(s).toLowerCase().startsWith(vs))
    .sort()
    .map((s, i) => {
      const suffix = stem(s).slice(vs.length);
      return {
        id: `x${i}`,
        kind: 'external' as const,
        file: s,
        label: path.basename(s),
        langHint: langFromName(only ? stem(s) : suffix),
      };
    });
}

export function embeddedTracks(p: ProbeResult): SubTrack[] {
  return textSubtitleStreams(p).map((s) => ({
    id: `e${s.index}`,
    kind: 'embedded' as const,
    stream: s.index,
    codec: s.codec_name,
    label: `内嵌 #${s.index}${s.tags?.language ? ` (${s.tags.language})` : ''}${s.tags?.title ? ` ${s.tags.title}` : ''}`,
    langHint: langFromTag(s.tags?.language) ?? langFromName(s.tags?.title ?? ''),
  }));
}

let scanning: Promise<ScanStats> | null = null;
export interface ScanStats { libraries: number; videos: number; probed: number; removed: number; ms: number }

let again = false;
/** Run a scan; if one is already running, run once more after it so new libraries are picked up. */
export function scan(): Promise<ScanStats> {
  if (scanning) { again = true; return scanning; }
  scanning = doScan().finally(() => {
    scanning = null;
    if (again) { again = false; void scan(); }
  });
  return scanning;
}
export const isScanning = () => scanning !== null;

async function doScan(): Promise<ScanStats> {
  const t0 = Date.now();
  const stamp = t0;
  await refreshRoots();
  const libs = await listLibraries();
  let videos = 0, probed = 0;
  const getRow = db.prepare('SELECT size, mtime, probe FROM videos WHERE id = ?');
  const upsert = db.prepare(`INSERT INTO videos (id, library, rel_path, dir, name, size, mtime, probe, subtitles, seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET size=excluded.size, mtime=excluded.mtime, probe=excluded.probe,
      subtitles=excluded.subtitles, seen_at=excluded.seen_at`);

  for (const lib of libs) {
    const root = libraryRoot(lib)!;
    const dirs = new Map<string, DirEntry>();
    await walk(root, '', dirs);
    for (const [dir, entry] of dirs) {
      for (const rel of entry.videos) {
        const abs = path.join(root, rel);
        const st = await fs.stat(abs).catch(() => null);
        if (!st) continue;
        const id = videoId(lib, rel);
        const row = getRow.get(id) as { size: number; mtime: number; probe: string | null } | undefined;
        let probeJson = row?.probe ?? null;
        const mtime = Math.floor(st.mtimeMs);
        if (!row || row.size !== st.size || row.mtime !== mtime || !probeJson) {
          try {
            probeJson = JSON.stringify(await probe(abs));
            probed++;
          } catch {
            probeJson = null;
          }
        }
        const p = probeJson ? (JSON.parse(probeJson) as ProbeResult) : null;
        const subs = [...matchSubs(rel, entry), ...(p ? embeddedTracks(p) : [])];
        upsert.run(id, lib, rel, dir, path.basename(rel), st.size, mtime, probeJson, JSON.stringify(subs), stamp);
        videos++;
      }
    }
  }
  const removed = db.prepare('DELETE FROM videos WHERE seen_at < ?').run(stamp).changes;
  return { libraries: libs.length, videos, probed, removed: Number(removed), ms: Date.now() - t0 };
}
