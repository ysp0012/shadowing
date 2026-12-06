import type { RawCue } from './types.js';

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;

function toSeconds(m: RegExpMatchArray): number {
  const [, h, mi, s, ms] = m;
  return Number(h ?? 0) * 3600 + Number(mi) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
}

function cleanLine(line: string): string {
  return line
    .replace(/<[^>]+>/g, '') // <i>, <font ...>, <c.color>
    .replace(/\{[^}]*\}/g, '') // {\an8} style overrides left in srt
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** SRT and WebVTT share the "start --> end" block layout. */
export function parseSrtOrVtt(text: string): RawCue[] {
  const cues: RawCue[] = [];
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [a, b] = lines[ti].split('-->');
    const ma = a.match(TIME);
    const mb = b?.match(TIME);
    if (!ma || !mb) continue;
    const body = lines.slice(ti + 1).map(cleanLine).filter(Boolean);
    if (!body.length) continue;
    cues.push({ start: toSeconds(ma), end: toSeconds(mb), lines: body });
  }
  return cues;
}

export function parseAss(text: string): RawCue[] {
  const cues: RawCue[] = [];
  let inEvents = false;
  let fields: string[] = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (/^\[.*\]$/.test(line)) {
      inEvents = line.toLowerCase() === '[events]';
      continue;
    }
    if (!inEvents) continue;
    if (/^format\s*:/i.test(line)) {
      fields = line.slice(line.indexOf(':') + 1).split(',').map((f) => f.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue\s*:/i.test(line)) continue;
    const parts = line.slice(line.indexOf(':') + 1).split(',');
    const textIdx = fields.indexOf('text');
    const get = (name: string) => parts[fields.indexOf(name)]?.trim() ?? '';
    const body = parts.slice(textIdx).join(',');
    if (/\\p[1-9]/.test(body)) continue; // vector drawings, not text
    const ma = get('start').match(TIME);
    const mb = get('end').match(TIME);
    if (!ma || !mb) continue;
    const lines = body
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\h/g, ' ')
      .split(/\\[Nn]/)
      .map(cleanLine)
      .filter(Boolean);
    if (!lines.length) continue;
    cues.push({ start: toSeconds(ma), end: toSeconds(mb), lines });
  }
  return cues.sort((x, y) => x.start - y.start);
}

export function parseSubtitle(text: string, ext: string): RawCue[] {
  const e = ext.toLowerCase().replace(/^\./, '');
  if (e === 'ass' || e === 'ssa' || /^\s*\[Script Info\]/i.test(text)) return parseAss(text);
  return parseSrtOrVtt(text);
}
