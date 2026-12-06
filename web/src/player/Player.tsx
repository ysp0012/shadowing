import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, fmtTime, type Cue, type Favorite, type Track } from '../api';
import { DISPLAY_LABEL, MODE_LABEL, usePrefs, type Display, type Mode } from '../prefs';
import { DictCard, Words, type Lookup } from './DictCard';
import { cueAt, useEngine } from './engine';
import { Icon } from './icons';
import { Settings } from './Settings';

export interface PlayerProps {
  title: string;
  langLabel?: string;
  /** Playable URL; undefined while the server is still preparing the file. */
  src?: string;
  /** Shown in place of the video while `src` is missing. */
  placeholder?: ReactNode;
  cues: Cue[];
  /** Key for remembering offset and position (video id or local file name). */
  stateKey: string;
  tracks?: Track[];
  picked?: string[];
  onPickTracks?: (ids: string[]) => void;
  /** Start here (seconds) instead of the saved position, e.g. when opened from a favourite. */
  startAt?: number;
  onClose: () => void;
}

/** Position and subtitle offset, saved per member on the server. */
function useProgress(key: string) {
  const [state, setState] = useState<{ position: number; offset: number; loaded: boolean }>({ position: 0, offset: 0, loaded: false });
  useEffect(() => {
    api.progress(key).then((p) => setState({ ...p, loaded: true })).catch(() => setState((s) => ({ ...s, loaded: true })));
  }, [key]);
  const save = (p: { position?: number; offset?: number }) => {
    setState((s) => ({ ...s, ...p }));
    void api.saveProgress(key, p).catch(() => {});
  };
  return [state, save] as const;
}

const DISPLAYS: Display[] = ['both', 'en', 'zh', 'none'];
const RATES = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5];

export function Player(props: PlayerProps) {
  const { title, langLabel, src, placeholder, stateKey, onClose } = props;
  const [prefs, setPrefs] = usePrefs();
  const [vstate, saveProgress] = useProgress(stateKey);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [favs, setFavs] = useState<Map<number, Favorite>>(new Map());
  const [noteFor, setNoteFor] = useState<Cue | null>(null);
  const set = (p: Partial<typeof prefs>) => setPrefs({ ...prefs, ...p });

  const videoRef = useRef<HTMLVideoElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [paused, setPaused] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const [videoError, setVideoError] = useState('');

  // Subtitle offset shifts every sentence; the engine works on shifted times.
  const cues = useMemo(
    () => (vstate.offset ? props.cues.map((c) => ({ ...c, start: c.start + vstate.offset, end: c.end + vstate.offset })) : props.cues),
    [props.cues, vstate.offset],
  );
  const engine = useEngine(videoRef, cues, prefs);
  const { cur, phase } = engine;

  const shownIdx = prefs.mode === 'continuous' || (prefs.mode === 'ab' && !engine.ab) ? cueAt(cues, time) : cur;
  const shown = shownIdx >= 0 ? cues[shownIdx] : undefined;
  const visible = shown && (prefs.mode !== 'continuous' || time <= shown.end + 0.3);

  useEffect(() => { setRevealed(false); }, [shownIdx]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${shownIdx}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [shownIdx]);
  useEffect(() => { if (videoRef.current) videoRef.current.playbackRate = prefs.rate; }, [prefs.rate, src]);

  // Remember where we were, every few seconds and when leaving.
  const posRef = useRef(0);
  posRef.current = time;
  const lastSaved = useRef(0);
  useEffect(() => {
    const save = () => {
      const t = posRef.current;
      if (t > 1 && Math.abs(t - lastSaved.current) > 1) { lastSaved.current = t; void api.saveProgress(stateKey, { position: t }).catch(() => {}); }
    };
    const id = window.setInterval(save, 5000);
    window.addEventListener('pagehide', save);
    return () => { clearInterval(id); window.removeEventListener('pagehide', save); save(); };
  }, [stateKey]);

  // Restore the saved position (or the requested start) once both the video and the progress are ready.
  const restored = useRef(false);
  const [metaReady, setMetaReady] = useState(false);
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !metaReady || !vstate.loaded || restored.current) return;
    restored.current = true;
    const target = props.startAt ?? vstate.position;
    if (target > 1 && target < v.duration - 3) v.currentTime = Math.max(0, target - (props.startAt !== undefined ? prefs.pad : 0));
    if (props.startAt !== undefined) void v.play().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaReady, vstate.loaded]);

  const onLoaded = () => {
    const v = videoRef.current!;
    setDuration(v.duration);
    v.playbackRate = prefs.rate;
    setMetaReady(true);
  };

  // Favourite sentences of this video.
  useEffect(() => {
    api.favorites(stateKey).then((list) => setFavs(new Map(list.map((f) => [f.cue_i, f])))).catch(() => {});
  }, [stateKey]);
  const toggleFav = async (c: Cue) => {
    const f = favs.get(c.i);
    const next = new Map(favs);
    if (f) { await api.removeFavorite(f.id); next.delete(c.i); }
    else next.set(c.i, await api.addFavorite({ videoKey: stateKey, videoName: title, cueI: c.i, start: c.start - vstate.offset, end: c.end - vstate.offset, en: c.en, zh: c.zh }));
    setFavs(next);
  };
  const saveNote = async (c: Cue, note: string) => {
    const f = favs.get(c.i);
    const next = new Map(favs);
    if (f) { await api.noteFavorite(f.id, note); next.set(c.i, { ...f, note }); }
    else next.set(c.i, await api.addFavorite({ videoKey: stateKey, videoName: title, cueI: c.i, start: c.start - vstate.offset, end: c.end - vstate.offset, en: c.en, zh: c.zh, note }));
    setFavs(next);
    setNoteFor(null);
  };

  const openWord = (c: Cue) => (word: string, e: React.MouseEvent) => {
    videoRef.current?.pause();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setLookup({ word, x: r.left + r.width / 2, y: r.top, context: { en: c.en, zh: c.zh, videoKey: stateKey, videoName: title, start: c.start - vstate.offset } });
  };

  const seekRatio = (e: React.PointerEvent<HTMLDivElement>) => {
    const v = videoRef.current;
    if (!v || !duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration;
  };

  const cycleDisplay = () => set({ display: DISPLAYS[(DISPLAYS.indexOf(prefs.display) + 1) % DISPLAYS.length] });
  const cycleRate = () => set({ rate: RATES[(RATES.indexOf(prefs.rate) + 1) % RATES.length] ?? 1 });
  const toggleLoop = () => set({ mode: prefs.mode === 'loop' ? 'continuous' : 'loop' });
  const toggleFull = async () => {
    const el = rootRef.current!;
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (el.requestFullscreen) await el.requestFullscreen().catch(() => setImmersive((x) => !x));
    else setImmersive((x) => !x); // iPhone Safari: no element fullscreen, hide the list instead
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA' || lookup || noteFor) return;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') { e.preventDefault(); engine.toggle(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); engine.prev(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); engine.next(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); set({ rate: Math.min(1.5, +(prefs.rate + 0.1).toFixed(1)) }); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); set({ rate: Math.max(0.5, +(prefs.rate - 0.1).toFixed(1)) }); }
      else if (k === 'r') toggleLoop();
      else if (k === 's') set({ mode: prefs.mode === 'shadow' ? 'continuous' : 'shadow' });
      else if (k === 'a') engine.markAb();
      else if (k === 'h') cycleDisplay();
      else if (k === 'enter') engine.replay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const talkTime = useMemo(() => props.cues.reduce((s, c) => s + Math.max(0, c.end - c.start), 0), [props.cues]);
  const playing = !paused || phase === 'gap';
  const inAb = (i: number) => engine.ab && i >= engine.ab[0] && i <= engine.ab[1];

  return (
    <div ref={rootRef} className={`player ${immersive ? 'immersive' : ''}`}>
      <main className="player-body">
        <section className="stage">
          <header className="player-top">
            <button className="icon" onClick={onClose} aria-label="返回"><Icon name="close" /></button>
            <div className="top-mid">
              <div className="title">{title}</div>
              <div className="seek-row">
                <span className="t">{fmtTime(time)}</span>
                <div className="progress" onPointerDown={seekRatio}>
                  <div className="fill" style={{ width: duration ? `${(time / duration) * 100}%` : 0 }} />
                  {engine.ab && duration > 0 && (
                    <div className="ab-range" style={{
                      left: `${(cues[engine.ab[0]].start / duration) * 100}%`,
                      width: `${((cues[engine.ab[1]].end - cues[engine.ab[0]].start) / duration) * 100}%`,
                    }} />
                  )}
                </div>
                <span className="t">{fmtTime(duration)}</span>
              </div>
            </div>
            <button className="icon" onClick={() => setShowSettings(true)} aria-label="设置"><Icon name="menu" /></button>
          </header>

          <div className="video-wrap">
            {src ? (
              <video
                ref={videoRef}
                src={src}
                playsInline
                preload="auto"
                onLoadedMetadata={onLoaded}
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onPlay={() => setPaused(false)}
                onPause={() => setPaused(true)}
                onError={() => setVideoError('浏览器无法播放这个视频。如果是本地 mkv 文件，建议放进 NAS 视频库，由服务器转换后播放。')}
                onClick={engine.toggle}
              />
            ) : <div className="preparing">{placeholder}</div>}
            {videoError && <div className="video-error">{videoError}</div>}
            <div className="status-tags">
              <span className="mode">{MODE_LABEL[prefs.mode]}{prefs.mode === 'loop' && prefs.loopTimes > 0 ? ` ${engine.repeat + 1}/${prefs.loopTimes}` : ''}</span>
              <span className="sep">|</span>
              <span>{DISPLAY_LABEL[prefs.display]}</span>
              <span className="sep">|</span>
              <span className="rate">{prefs.rate}倍速</span>
            </div>
            {phase === 'gap' && (
              <div className="gap-overlay" onClick={engine.toggle}>
                <div className="gap-label">跟读{prefs.shadowRepeat > 1 ? `（第 ${engine.repeat + 1}/${prefs.shadowRepeat} 遍）` : ''}，点击跳过</div>
                <div className="gap-bar"><div key={`${cur}-${engine.repeat}`} style={{ animationDuration: `${engine.gapMs}ms` }} /></div>
              </div>
            )}
          </div>

          <div className={`subtitle ${prefs.mask && !revealed ? 'masked' : ''}`} onClick={() => setRevealed(true)}>
            {visible && shown && prefs.display !== 'none' ? (
              <>
                {prefs.display !== 'zh' && shown.en && (
                  <div className="en">
                    <span className="sub-tools" onClick={(e) => e.stopPropagation()}>
                      <button className={favs.has(shown.i) ? 'on' : ''} onClick={() => toggleFav(shown)} title="收藏这句">{favs.has(shown.i) ? '★' : '☆'}</button>
                      <button onClick={() => setNoteFor(shown)} title="笔记">✎</button>
                    </span>
                    <span className="num">{shown.i}</span>
                    {prefs.mask && !revealed ? shown.en : <Words text={shown.en} onWord={openWord(shown)} active={lookup?.word} />}
                  </div>
                )}
                {prefs.display !== 'en' && shown.zh && <div className="zh">{prefs.display === 'zh' && <span className="num">{shown.i}</span>}{shown.zh}</div>}
              </>
            ) : <div className="en placeholder">{prefs.display === 'none' && shown ? `第 ${shown.i} 句（字幕已隐藏）` : ' '}</div>}
            {prefs.mask && !revealed && visible && <div className="mask-hint">点击显示字幕</div>}
          </div>

          <div className="controls">
            <div className="row main">
              <button className="icon" onClick={engine.prev} aria-label="上一句"><Icon name="prev" size={28} /></button>
              <button className="icon play" onClick={engine.toggle} aria-label={playing ? '暂停' : '播放'}>
                <Icon name={playing && phase !== 'gap' ? 'pause' : 'play'} size={40} fill />
              </button>
              <button className="icon" onClick={engine.next} aria-label="下一句"><Icon name="next" size={28} /></button>
            </div>
            <div className="row tools">
              <button className={`tool ${prefs.mode === 'loop' ? 'on' : ''}`} onClick={toggleLoop} title="单句循环 (R)">
                <Icon name="repeat" /><span>1</span>
              </button>
              <button className={`tool ${engine.ab ? 'on' : ''}`} onClick={() => { if (prefs.mode !== 'ab') set({ mode: 'ab' }); engine.markAb(); }} title="AB 循环 (A)">
                <b>{!engine.ab ? 'A↔B' : engine.ab[0] === engine.ab[1] ? 'A…' : 'AB✓'}</b>
              </button>
              <button className={`tool ${prefs.mode === 'shadow' ? 'on' : ''}`} onClick={() => set({ mode: prefs.mode === 'shadow' ? 'continuous' : 'shadow' })} title="影子跟读 (S)">
                <b>跟读</b>
              </button>
              <button className="tool" onClick={cycleDisplay} title="字幕显示 (H)"><Icon name="sub" /></button>
              <button className={`tool ${prefs.mask ? 'on' : ''}`} onClick={() => set({ mask: !prefs.mask })} title="遮挡字幕"><Icon name="mask" /></button>
              <button className="tool" onClick={cycleRate} title="倍速 (↑↓)"><b>{prefs.rate.toFixed(1)}x</b></button>
              <button className="tool" onClick={toggleFull} title="全屏"><Icon name="full" /></button>
            </div>
          </div>
        </section>

        <aside className="cue-list">
          <div className="cue-head">
            <div className="cue-title">{title}{langLabel && <span className="lang"> ■ {langLabel}</span>}</div>
            <div className="muted small">{cues.length} 句字幕 · 对白时长 {fmtTime(talkTime)}</div>
          </div>
          <div className="cues" ref={listRef}>
            {cues.map((c, i) => (
              <div key={c.i} data-i={i} className={`cue ${i === shownIdx ? 'active' : ''} ${inAb(i) ? 'in-ab' : ''}`} onClick={() => engine.seekTo(i)}>
                <div className="meta">{favs.has(c.i) && <span className="fav">★ </span>}{c.i} · {fmtTime(c.start)}{favs.get(c.i)?.note && <span className="note"> · {favs.get(c.i)!.note}</span>}</div>
                {prefs.display !== 'zh' && <div className="en">{i === shownIdx ? <Words text={c.en} onWord={openWord(c)} active={lookup?.word} /> : c.en}</div>}
                {prefs.display !== 'en' && c.zh && <div className="zh">{c.zh}</div>}
              </div>
            ))}
            {!cues.length && <div className="muted pad">没有字幕。可以在右上角菜单里选择字幕文件。</div>}
          </div>
        </aside>
      </main>

      {lookup && <DictCard lookup={lookup} onClose={() => setLookup(null)} />}
      {noteFor && <NoteModal cue={noteFor} initial={favs.get(noteFor.i)?.note ?? ''} onSave={(n) => saveNote(noteFor, n)} onClose={() => setNoteFor(null)} />}
      {showSettings && (
        <Settings
          prefs={prefs} setPrefs={set}
          offset={vstate.offset} setOffset={(offset) => saveProgress({ offset })}
          tracks={props.tracks} picked={props.picked} onPickTracks={props.onPickTracks}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}

function NoteModal({ cue, initial, onSave, onClose }: { cue: Cue; initial: string; onSave: (note: string) => void; onClose: () => void }) {
  const [note, setNote] = useState(initial);
  return (
    <div className="sheet-backdrop center" onClick={onClose}>
      <div className="note-modal" onClick={(e) => e.stopPropagation()}>
        <div className="muted small">第 {cue.i} 句</div>
        <div className="note-en">{cue.en}</div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="写点笔记：难点、连读、用法…" autoFocus rows={4} />
        <div className="note-actions">
          <button className="btn ghost" onClick={onClose}>取消</button>
          <button className="btn" onClick={() => onSave(note.trim())}>保存（同时收藏这句）</button>
        </div>
      </div>
    </div>
  );
}

export type { Mode };
