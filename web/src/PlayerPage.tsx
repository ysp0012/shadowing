import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmtTime, type Cue, type CueResult, type PlayInfo, type VideoDetail } from './api';

/** Index of the sentence playing at time t (last cue that started at or before t). */
function cueAt(cues: Cue[], t: number): number {
  let lo = 0, hi = cues.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t + 0.05) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

export function PlayerPage({ id }: { id: string }) {
  const [video, setVideo] = useState<VideoDetail | null>(null);
  const [play, setPlay] = useState<PlayInfo | null>(null);
  const [subs, setSubs] = useState<CueResult | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [time, setTime] = useState(0);
  const [paused, setPaused] = useState(true);
  const [rate, setRate] = useState(1);
  const videoRef = useRef<HTMLVideoElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { api.video(id).then(setVideo).catch((e) => setError(e.message)); }, [id]);

  // Ask for a playable URL; mkv files are converted once, so poll until ready.
  useEffect(() => {
    let stop = false;
    let timer: number;
    const poll = async () => {
      try {
        const info = await api.play(id);
        if (stop) return;
        setPlay(info);
        if (!info.ready) timer = window.setTimeout(poll, 1000);
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [id]);

  useEffect(() => {
    setSubs(null);
    api.cues(id, picked).then((r) => { setSubs(r); if (!picked.length) setPicked(r.used); }).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, picked.join(',')]);

  const cues = subs?.cues ?? [];
  const current = useMemo(() => cueAt(cues, time), [cues, time]);
  const cue = current >= 0 ? cues[current] : undefined;
  const inCue = cue && time <= cue.end + 0.1;

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${current}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [current]);

  const seekTo = useCallback((i: number) => {
    const v = videoRef.current;
    const c = cues[Math.max(0, Math.min(cues.length - 1, i))];
    if (!v || !c) return;
    v.currentTime = c.start;
    void v.play();
  }, [cues]);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play(); else v.pause();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      if (e.code === 'ArrowLeft') { e.preventDefault(); seekTo(current - 1); }
      if (e.code === 'ArrowRight') { e.preventDefault(); seekTo(current + 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => { if (videoRef.current) videoRef.current.playbackRate = rate; }, [rate, play?.ready]);

  const duration = video?.duration ?? 0;
  const pickTrack = (slot: 0 | 1, value: string) => {
    const next = [...picked];
    next[slot] = value;
    setPicked(next.filter(Boolean));
  };

  return (
    <div className="player">
      <header className="player-top">
        <button className="icon" onClick={() => history.length > 1 ? history.back() : (location.hash = '#/')} aria-label="返回">✕</button>
        <span className="t">{fmtTime(time)}</span>
        <div className="progress"><div style={{ width: duration ? `${(time / duration) * 100}%` : 0 }} /></div>
        <span className="t">{fmtTime(duration)}</span>
      </header>

      <main className="player-body">
        <section className="stage">
          <div className="title">{video?.name.replace(/\.[^.]+$/, '')}</div>
          <div className="video-wrap">
            {play?.ready ? (
              <video
                ref={videoRef}
                src={play.url}
                playsInline
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onPlay={() => setPaused(false)}
                onPause={() => setPaused(true)}
                onClick={toggle}
              />
            ) : (
              <div className="preparing">
                {error ? <p className="error">{error}</p> : (
                  <>
                    <p>{play ? '首次播放，正在转换视频格式…' : '加载中…'}</p>
                    {play && <div className="bar"><div style={{ width: `${Math.round(play.progress * 100)}%` }} /></div>}
                    {play && <p className="muted">{Math.round(play.progress * 100)}%（只需转换一次，之后秒开）</p>}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="subtitle">
            {inCue && cue ? (
              <>
                <div className="en"><span className="num">{cue.i}</span>{cue.en}</div>
                {cue.zh && <div className="zh">{cue.zh}</div>}
              </>
            ) : <div className="en muted">&nbsp;</div>}
          </div>
          <div className="controls">
            <button className="icon" onClick={() => seekTo(current - 1)} aria-label="上一句">⏮</button>
            <button className="icon big" onClick={toggle} aria-label="播放">{paused ? '▶' : '❚❚'}</button>
            <button className="icon" onClick={() => seekTo(current + 1)} aria-label="下一句">⏭</button>
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="倍速">
              {[0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5].map((r) => <option key={r} value={r}>{r.toFixed(1)}x</option>)}
            </select>
          </div>
        </section>

        <aside className="cue-list">
          <div className="cue-head">
            <div>{cues.length} 句字幕 · {subs ? langLabel(subs.lang) : '加载中'}</div>
            {video && video.tracks.length > 0 && (
              <div className="tracks">
                <select value={picked[0] ?? ''} onChange={(e) => pickTrack(0, e.target.value)} aria-label="字幕">
                  {video.tracks.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
                <select value={picked[1] ?? ''} onChange={(e) => pickTrack(1, e.target.value)} aria-label="第二字幕">
                  <option value="">（不合并第二字幕）</option>
                  {video.tracks.filter((t) => t.id !== picked[0]).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
            )}
            {video && video.tracks.length === 0 && <div className="muted">没有找到字幕文件</div>}
          </div>
          <div className="cues" ref={listRef}>
            {cues.map((c, i) => (
              <div key={c.i} data-i={i} className={`cue ${i === current ? 'active' : ''}`} onClick={() => seekTo(i)}>
                <div className="meta">{c.i} · {fmtTime(c.start)}</div>
                <div className="en">{c.en}</div>
                {c.zh && <div className="zh">{c.zh}</div>}
              </div>
            ))}
          </div>
        </aside>
      </main>
    </div>
  );
}

const langLabel = (l: string) => ({ bilingual: '英语·中文', en: '英语', zh: '中文', unknown: '未知' }[l] ?? l);
