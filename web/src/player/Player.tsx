import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fmtTime, type Cue, type Track } from '../api';
import { DISPLAY_LABEL, MODE_LABEL, usePrefs, useVideoState, type Display, type Mode } from '../prefs';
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
  onClose: () => void;
}

const DISPLAYS: Display[] = ['both', 'en', 'zh', 'none'];
const RATES = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5];

export function Player(props: PlayerProps) {
  const { title, langLabel, src, placeholder, stateKey, onClose } = props;
  const [prefs, setPrefs] = usePrefs();
  const [vstate, setVstate] = useVideoState(stateKey);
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
  useEffect(() => {
    const save = () => posRef.current > 1 && setVstate({ ...vstate, position: posRef.current });
    const id = window.setInterval(save, 5000);
    window.addEventListener('pagehide', save);
    return () => { clearInterval(id); window.removeEventListener('pagehide', save); save(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vstate.offset]);

  const onLoaded = () => {
    const v = videoRef.current!;
    setDuration(v.duration);
    v.playbackRate = prefs.rate;
    if (vstate.position > 3 && vstate.position < v.duration - 5) v.currentTime = vstate.position;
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
      if (tag === 'SELECT' || tag === 'INPUT') return;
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
                {prefs.display !== 'zh' && shown.en && <div className="en"><span className="num">{shown.i}</span>{shown.en}</div>}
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
                <div className="meta">{c.i} · {fmtTime(c.start)}</div>
                {prefs.display !== 'zh' && <div className="en">{c.en}</div>}
                {prefs.display !== 'en' && c.zh && <div className="zh">{c.zh}</div>}
              </div>
            ))}
            {!cues.length && <div className="muted pad">没有字幕。可以在右上角菜单里选择字幕文件。</div>}
          </div>
        </aside>
      </main>

      {showSettings && (
        <Settings
          prefs={prefs} setPrefs={set}
          offset={vstate.offset} setOffset={(offset) => setVstate({ ...vstate, offset })}
          tracks={props.tracks} picked={props.picked} onPickTracks={props.onPickTracks}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}

export type { Mode };
