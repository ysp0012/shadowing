import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, speak, type DictEntry, type DictResult } from '../api';

export interface WordContext { en: string; zh: string; videoKey: string; videoName: string; start: number }
export interface Lookup { word: string; x: number; y: number; context: WordContext }

/** Clickable English words. Punctuation and spaces stay plain text. */
export function Words({ text, onWord, active }: { text: string; onWord: (word: string, e: React.MouseEvent) => void; active?: string }) {
  const parts = text.split(/([A-Za-z][A-Za-z'’-]*)/);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? (
        <span key={i} className={`w ${active && p.toLowerCase() === active.toLowerCase() ? 'sel' : ''}`}
          onClick={(e) => { e.stopPropagation(); onWord(p, e); }}>{p}</span>
      ) : p))}
    </>
  );
}

function Entry({ e, main }: { e: DictEntry; main?: boolean }) {
  return (
    <div className={main ? 'entry' : 'entry base'}>
      {!main && <div className="base-head">原形 <b>{e.word}</b>{e.phonetic && <span className="ph"> [{e.phonetic}]</span>}</div>}
      <ul>{e.meanings.slice(0, main ? 5 : 3).map((m, i) => <li key={i}>{m}</li>)}</ul>
    </div>
  );
}

export function DictCard({ lookup, onClose }: { lookup: Lookup; onClose: () => void }) {
  const [res, setRes] = useState<DictResult | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: 0 });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRes(null); setError('');
    api.dict(lookup.word).then(setRes).catch((e) => setError(e.message));
    api.word(lookup.word).then((w) => setSaved(!!w)).catch(() => {});
    speak(lookup.word);
  }, [lookup.word]);

  // Place the card above the tapped word, or below it if there is no room; keep it on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, lookup.x - w / 2));
    const top = lookup.y - h - 14 > 8 ? lookup.y - h - 14 : Math.min(window.innerHeight - h - 8, lookup.y + 24);
    setPos({ left, top });
  }, [lookup.x, lookup.y, res, error]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const main = res?.entry ?? res?.base ?? null;
  const toggleSave = async () => {
    const word = (main?.word ?? lookup.word).toLowerCase();
    if (saved) {
      await api.removeWord(word);
      setSaved(false);
    } else {
      const c = lookup.context;
      await api.addWord({
        word, phonetic: main?.phonetic, translation: main?.meanings.join('；'),
        contextEn: c.en, contextZh: c.zh, videoKey: c.videoKey, videoName: c.videoName, start: c.start,
      });
      setSaved(true);
    }
  };

  return (
    <>
      <div className="dict-backdrop" onClick={onClose} />
      <div ref={ref} className="dict-card" style={pos} role="dialog" aria-label={`${lookup.word} 释义`}>
        <div className="dict-head">
          <span className="dict-word">{main?.word ?? lookup.word}</span>
          <button className={`icon star ${saved ? 'on' : ''}`} onClick={toggleSave} title={saved ? '移出生词本' : '加入生词本'}>{saved ? '★' : '☆'}</button>
          <button className="icon close" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="dict-ph">
          {main?.phonetic && <span>[{main.phonetic}]</span>}
          <button className="say" onClick={() => speak(main?.word ?? lookup.word, 'en-US')}>美 🔊</button>
          <button className="say" onClick={() => speak(main?.word ?? lookup.word, 'en-GB')}>英 🔊</button>
        </div>
        {!res && !error && <p className="muted">查询中…</p>}
        {error && <p className="error">{error}</p>}
        {res && !main && <p className="muted">词典里没有找到 "{res.query}"</p>}
        {main && <Entry e={main} main />}
        {res?.entry && res.base && <Entry e={res.base} />}
        {main && main.tags.length > 0 && <div className="dict-tags">{main.tags.map((t) => <span key={t}>{t}</span>)}</div>}
      </div>
    </>
  );
}
