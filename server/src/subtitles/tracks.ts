import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { decodeText } from './decode.js';
import { parseSubtitle } from './parse.js';
import { detectLang, mergeTracks, toCues } from './bilingual.js';
import type { Cue, SubLang } from './types.js';

const run = promisify(execFile);

export interface SubTrack {
  id: string;
  kind: 'external' | 'embedded';
  /** external: path relative to the library root */
  file?: string;
  /** embedded: ffprobe stream index */
  stream?: number;
  codec?: string;
  label: string;
  langHint?: SubLang;
}

export function langFromName(s: string): SubLang | undefined {
  const t = s.toLowerCase();
  const en = /(^|[^a-z])(en|eng|english)([^a-z]|$)|英/.test(t);
  const zh = /(^|[^a-z])(zh|chs|cht|chi|zho|sc|tc|gb|big5|chinese)([^a-z]|$)|zh-|中|简|繁|双语/.test(t);
  if (/双语|bilingual|chs&eng|chs\.eng|eng\.chs/.test(t) || (en && zh)) return 'bilingual';
  if (en) return 'en';
  if (zh) return 'zh';
  return undefined;
}

export function langFromTag(tag?: string): SubLang | undefined {
  if (!tag) return undefined;
  const t = tag.toLowerCase();
  if (['en', 'eng'].includes(t)) return 'en';
  if (['zh', 'chi', 'zho', 'chs', 'cht'].includes(t)) return 'zh';
  return undefined;
}

export interface LoadedTrack {
  cues: Cue[];
  lang: SubLang;
}

const memo = new Map<string, LoadedTrack>();

export async function loadTrack(videoId: string, videoAbs: string, libRoot: string, track: SubTrack): Promise<LoadedTrack> {
  const key = `${videoId}:${track.id}`;
  const hit = memo.get(key);
  if (hit) return hit;
  let text: string;
  let ext: string;
  if (track.kind === 'external' && track.file) {
    const abs = path.join(libRoot, track.file);
    text = decodeText(await fs.readFile(abs));
    ext = path.extname(abs);
  } else {
    const cacheDir = path.join(config.dataDir, 'cache', 'subs');
    await fs.mkdir(cacheDir, { recursive: true });
    const isAss = track.codec === 'ass' || track.codec === 'ssa';
    ext = isAss ? '.ass' : '.srt';
    const out = path.join(cacheDir, `${videoId}-${track.stream}${ext}`);
    try {
      text = await fs.readFile(out, 'utf8');
    } catch {
      await run('ffmpeg', ['-v', 'error', '-y', '-i', videoAbs, '-map', `0:${track.stream}`, '-f', isAss ? 'ass' : 'srt', out], { timeout: 120_000 });
      text = await fs.readFile(out, 'utf8');
    }
  }
  const cues = toCues(parseSubtitle(text, ext));
  const loaded = { cues, lang: detectLang(cues) };
  if (memo.size > 200) memo.delete(memo.keys().next().value!);
  memo.set(key, loaded);
  return loaded;
}

/**
 * Choose what to show by default: a bilingual track if there is one,
 * otherwise an English track merged with a Chinese one, otherwise English alone.
 * External files are preferred over embedded tracks.
 */
export async function autoCues(
  videoId: string, videoAbs: string, libRoot: string, tracks: SubTrack[],
): Promise<{ cues: Cue[]; lang: SubLang; used: string[] }> {
  const ordered = [...tracks].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'external' ? -1 : 1));
  const loaded: { t: SubTrack; l: LoadedTrack }[] = [];
  for (const t of ordered) {
    // Embedded tracks are costly to extract: only load those whose language tag looks useful.
    if (t.kind === 'embedded' && t.langHint !== 'en' && t.langHint !== 'zh' && loaded.length) continue;
    try {
      loaded.push({ t, l: await loadTrack(videoId, videoAbs, libRoot, t) });
    } catch {
      /* unreadable track: skip */
    }
    const bi = loaded.find((x) => x.l.lang === 'bilingual');
    if (bi) return { cues: bi.l.cues, lang: 'bilingual', used: [bi.t.id] };
  }
  const en = loaded.find((x) => x.l.lang === 'en');
  const zh = loaded.find((x) => x.l.lang === 'zh');
  if (en && zh) return { cues: mergeTracks(en.l.cues, zh.l.cues), lang: 'bilingual', used: [en.t.id, zh.t.id] };
  if (en) return { cues: en.l.cues, lang: 'en', used: [en.t.id] };
  const any = loaded[0];
  if (any) return { cues: any.l.cues, lang: any.l.lang, used: [any.t.id] };
  return { cues: [], lang: 'unknown', used: [] };
}

export async function combineTracks(
  videoId: string, videoAbs: string, libRoot: string, picked: SubTrack[],
): Promise<{ cues: Cue[]; lang: SubLang; used: string[] }> {
  const loaded = await Promise.all(picked.map((t) => loadTrack(videoId, videoAbs, libRoot, t)));
  if (loaded.length === 1) return { ...loaded[0], used: [picked[0].id] };
  const enIdx = loaded.findIndex((l) => l.lang === 'en' || l.lang === 'bilingual');
  const primary = loaded[enIdx >= 0 ? enIdx : 0];
  const other = loaded.find((l) => l !== primary)!;
  return { cues: mergeTracks(primary.cues, other.cues), lang: 'bilingual', used: picked.map((t) => t.id) };
}
