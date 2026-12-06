// Build the offline dictionary (SQLite) from ECDICT (MIT, https://github.com/skywind3000/ECDICT).
// Usage: node build-dict.mjs <ecdict.csv> <lemma.en.txt> <out.db>
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [csvPath, lemmaPath, outPath] = process.argv.slice(2);
if (!csvPath || !outPath) {
  console.error('usage: node build-dict.mjs <ecdict.csv> <lemma.en.txt> <out.db>');
  process.exit(1);
}

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, newlines inside quotes). */
function* parseCsv(text) {
  let row = [], field = '', i = 0, quoted = false;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"') { quoted = true; i++; continue; }
    if (ch === ',') { row.push(field); field = ''; i++; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; i++;
      yield row; row = [];
      continue;
    }
    field += ch; i++;
  }
  if (field || row.length) { row.push(field); yield row; }
}

fs.rmSync(outPath, { force: true });
const db = new DatabaseSync(outPath);
db.exec(`
PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;
CREATE TABLE dict (
  word TEXT PRIMARY KEY COLLATE NOCASE,
  phonetic TEXT, translation TEXT, pos TEXT, collins INTEGER, oxford INTEGER,
  tag TEXT, bnc INTEGER, frq INTEGER, exchange TEXT
) WITHOUT ROWID;
CREATE TABLE lemma (form TEXT PRIMARY KEY COLLATE NOCASE, base TEXT NOT NULL) WITHOUT ROWID;
`);

const WORD = /^[A-Za-z][A-Za-z'.\- ]{0,38}$/;
const insert = db.prepare('INSERT OR IGNORE INTO dict VALUES (?,?,?,?,?,?,?,?,?,?)');
const insertLemma = db.prepare('INSERT OR IGNORE INTO lemma VALUES (?, ?)');
let header, kept = 0, total = 0;
const forms = [];

db.exec('BEGIN');
for (const r of parseCsv(fs.readFileSync(csvPath, 'utf8'))) {
  if (!header) { header = r; continue; }
  total++;
  const [word, phonetic, , translation, pos, collins, oxford, tag, bnc, frq, exchange] = r;
  if (!word || !translation || !WORD.test(word)) continue;
  // Skip rare multi-word entries to keep the file small; single words are all kept.
  if (word.includes(' ') && !Number(frq) && !Number(bnc) && !Number(collins) && !tag) continue;
  insert.run(word, phonetic || null, translation.replace(/\\n/g, '\n'), pos || null,
    Number(collins) || 0, Number(oxford) || 0, tag || null, Number(bnc) || 0, Number(frq) || 0, exchange || null);
  kept++;
  // exchange: "p:played/d:played/i:playing/3:plays" -> each form points back to the base word
  for (const part of (exchange || '').split('/')) {
    const [k, v] = part.split(':');
    if (v && k !== '0' && k !== '1' && v.toLowerCase() !== word.toLowerCase()) forms.push([v, word]);
  }
}
for (const [f, b] of forms) insertLemma.run(f, b);

// BNC lemma list: "be/4109826 -> is,was,are,..."
if (lemmaPath && fs.existsSync(lemmaPath)) {
  for (const line of fs.readFileSync(lemmaPath, 'utf8').split('\n')) {
    if (!line || line.startsWith(';')) continue;
    const m = line.match(/^([^/]+)\/\d+\s*->\s*(.+)$/);
    if (!m) continue;
    for (const f of m[2].split(',')) if (f.trim() && f.trim() !== m[1]) insertLemma.run(f.trim(), m[1]);
  }
}
db.exec('COMMIT');
db.exec('VACUUM');
const nLemma = db.prepare('SELECT COUNT(*) n FROM lemma').get().n;
db.close();
console.log(`dict: kept ${kept} of ${total} entries, ${nLemma} word forms -> ${outPath} (${(fs.statSync(outPath).size / 1e6).toFixed(1)} MB)`);
