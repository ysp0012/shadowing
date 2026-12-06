import type { Cue, RawCue, SubLang } from './types.js';

const CJK = /[㐀-䶿一-鿿豈-﫿]/;
const LATIN = /[A-Za-z]/;

export const hasCjk = (s: string) => CJK.test(s);

/**
 * Turn raw cues into sentences with separate English and Chinese text.
 * Lines containing Chinese characters go to `zh`, the rest to `en`.
 * Cues sharing the same time span (common in bilingual .ass with one style per language) are merged.
 */
export function toCues(raw: RawCue[]): Cue[] {
  const groups: RawCue[] = [];
  for (const c of [...raw].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = groups.at(-1);
    if (last && Math.abs(last.start - c.start) < 0.05 && Math.abs(last.end - c.end) < 0.05) {
      last.lines.push(...c.lines);
    } else {
      groups.push({ start: c.start, end: c.end, lines: [...c.lines] });
    }
  }
  const cues: Cue[] = [];
  for (const g of groups) {
    const en: string[] = [];
    const zh: string[] = [];
    for (const line of g.lines) (hasCjk(line) ? zh : en).push(line);
    const enText = en.join(' ').trim();
    const zhText = zh.join(' ').trim();
    if (!enText && !zhText) continue;
    if (!LATIN.test(enText) && !zhText) continue; // music notes, "♪", etc.
    cues.push({ i: cues.length + 1, start: round(g.start), end: round(g.end), en: enText, zh: zhText });
  }
  return cues;
}

export function detectLang(cues: Cue[]): SubLang {
  if (!cues.length) return 'unknown';
  const en = cues.filter((c) => c.en).length / cues.length;
  const zh = cues.filter((c) => c.zh).length / cues.length;
  if (en > 0.5 && zh > 0.5) return 'bilingual';
  if (en >= zh && en > 0.3) return 'en';
  if (zh > 0.3) return 'zh';
  return 'unknown';
}

/** Attach Chinese text from a separate track to English cues by time overlap. */
export function mergeTracks(enCues: Cue[], zhCues: Cue[]): Cue[] {
  let j = 0;
  return enCues.map((c) => {
    while (j < zhCues.length && zhCues[j].end <= c.start) j++;
    const parts: string[] = [];
    for (let k = j; k < zhCues.length && zhCues[k].start < c.end; k++) {
      const z = zhCues[k];
      const overlap = Math.min(c.end, z.end) - Math.max(c.start, z.start);
      const shorter = Math.min(c.end - c.start, z.end - z.start) || 1;
      if (overlap / shorter >= 0.5 && z.zh) parts.push(z.zh);
    }
    return { ...c, zh: c.zh || parts.join(' ') };
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;
