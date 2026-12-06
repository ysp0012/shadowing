import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import { config } from './config.js';

interface Row {
  word: string; phonetic: string | null; translation: string; collins: number; oxford: number;
  tag: string | null; bnc: number; frq: number; exchange: string | null;
}

const TAGS: Record<string, string> = {
  zk: '中考', gk: '高考', cet4: '四级', cet6: '六级', ky: '考研', toefl: '托福', ielts: '雅思', gre: 'GRE',
};

let dict: DatabaseSync | null | undefined;
function open(): DatabaseSync | null {
  if (dict !== undefined) return dict;
  const candidates = [config.dictPath, '/app/dict/ecdict.db', path.join(config.dataDir, 'ecdict.db')].filter(Boolean);
  const file = candidates.find((f) => fs.existsSync(f));
  dict = file ? new DatabaseSync(file, { readOnly: true }) : null;
  return dict;
}

const format = (r: Row) => ({
  word: r.word,
  phonetic: r.phonetic ?? '',
  meanings: r.translation.split('\n').map((s) => s.trim()).filter(Boolean),
  tags: (r.tag ?? '').split(' ').map((t) => TAGS[t]).filter(Boolean),
  stars: r.collins,
  oxford: !!r.oxford,
});

/** Look up a word as it appears in a subtitle: tries the exact form, then its base form (played → play). */
export function lookup(raw: string) {
  const d = open();
  if (!d) return null;
  const word = raw.trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '').replace(/[’‘]/g, "'");
  if (!word) return { query: raw, entry: null, base: null };
  const get = d.prepare('SELECT * FROM dict WHERE word = ?');
  const tries = [word, word.toLowerCase(), word.replace(/'s$/i, ''), word.replace(/s'$/i, 's')];
  let entry: Row | undefined;
  for (const w of tries) if ((entry = get.get(w) as Row | undefined)) break;
  const lemma = d.prepare('SELECT base FROM lemma WHERE form = ?').get(entry?.word ?? word.toLowerCase()) as { base: string } | undefined;
  const base = lemma ? (get.get(lemma.base) as Row | undefined) : undefined;
  return { query: word, entry: entry ? format(entry) : null, base: base && base.word !== entry?.word ? format(base) : null };
}

export function registerDict(app: FastifyInstance) {
  app.get<{ Params: { word: string } }>('/api/dict/:word', async (req, reply) => {
    const r = lookup(req.params.word);
    if (!r) return reply.code(503).send({ error: '词典文件不存在，请使用官方 Docker 镜像或运行 npm run dict' });
    reply.header('cache-control', 'private, max-age=86400');
    return r;
  });
}
