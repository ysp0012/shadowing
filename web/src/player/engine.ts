import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Cue } from '../api';
import type { Prefs } from '../prefs';

/** Last cue that started at or before t. */
export function cueAt(cues: Cue[], t: number): number {
  let lo = 0, hi = cues.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t + 0.05) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** The sentence playing now, or the next one if t falls in a gap. */
function cueFor(cues: Cue[], t: number, pad: number): number {
  const i = cueAt(cues, t);
  if (i >= 0 && t < cues[i].end + pad) return i;
  return Math.min(i + 1, cues.length - 1);
}

export type Phase = 'normal' | 'waiting' | 'gap';

/**
 * Drives sentence-based playback on a <video>: pauses, loops and shadowing gaps.
 * Checks the play head every animation frame, which is far more precise than `timeupdate`.
 */
export function useEngine(videoRef: RefObject<HTMLVideoElement | null>, cues: Cue[], prefs: Prefs) {
  const [cur, setCurState] = useState(-1);
  const [phase, setPhase] = useState<Phase>('normal');
  const [gapMs, setGapMs] = useState(0);
  const [ab, setAb] = useState<[number, number] | null>(null);
  const [repeat, setRepeat] = useState(0);

  const curRef = useRef(-1);
  const countRef = useRef(0);
  const gapTimer = useRef<number | undefined>(undefined);
  const prefsRef = useRef(prefs);
  const abRef = useRef(ab);
  const cuesRef = useRef(cues);
  prefsRef.current = prefs;
  abRef.current = ab;
  cuesRef.current = cues;

  const setCur = (i: number) => { curRef.current = i; setCurState(i); };
  const setCount = (n: number) => { countRef.current = n; setRepeat(n); };
  const clearGap = () => { clearTimeout(gapTimer.current); gapTimer.current = undefined; };

  const seekTo = useCallback((i: number, autoplay = true) => {
    const v = videoRef.current;
    const list = cuesRef.current;
    if (!v || !list.length) return;
    const k = Math.max(0, Math.min(list.length - 1, i));
    clearGap();
    setPhase('normal');
    setCount(0);
    setCur(k);
    v.currentTime = Math.max(0, list[k].start - prefsRef.current.pad);
    if (autoplay) void v.play();
  }, [videoRef]);

  // Reset counters when the mode changes.
  useEffect(() => { clearGap(); setPhase('normal'); setCount(0); }, [prefs.mode]);
  useEffect(() => () => clearGap(), []);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = videoRef.current;
      const list = cuesRef.current;
      if (!v || v.paused || v.seeking || !list.length) return;
      const { mode, pad, loopTimes, shadowGap, shadowRepeat } = prefsRef.current;
      const t = v.currentTime;

      if (mode === 'continuous' || (mode === 'ab' && !abRef.current)) {
        const i = cueAt(list, t);
        if (i !== curRef.current) setCur(i);
        return;
      }

      if (mode === 'ab' && abRef.current) {
        const [a, b] = abRef.current;
        if (t >= list[b].end + pad || t < list[a].start - pad - 1) {
          v.currentTime = Math.max(0, list[a].start - pad);
          setCur(a);
          return;
        }
        const i = Math.max(a, cueAt(list, t));
        if (i !== curRef.current) setCur(i);
        return;
      }

      let i = curRef.current;
      const c = list[i];
      // First frame, or the user jumped somewhere else (progress bar): follow the play head.
      if (!c || t < c.start - pad - 1 || t > c.end + pad + 1) {
        i = cueFor(list, t, pad);
        setCur(i);
        countRef.current = 0;
        return;
      }
      if (t < c.end + pad) return;

      // Reached the end of the current sentence.
      const last = i >= list.length - 1;
      if (mode === 'sentence') {
        v.pause();
        setPhase('waiting');
      } else if (mode === 'loop') {
        const n = countRef.current + 1;
        if (loopTimes === 0 || n < loopTimes) {
          setCount(n);
          v.currentTime = Math.max(0, c.start - pad);
        } else if (!last) {
          setCount(0);
          setCur(i + 1);
          v.currentTime = Math.max(0, list[i + 1].start - pad);
        } else {
          v.pause();
          setPhase('waiting');
        }
      } else if (mode === 'shadow') {
        v.pause();
        const ms = Math.max(800, ((c.end - c.start) / v.playbackRate) * shadowGap * 1000);
        setGapMs(ms);
        setPhase('gap');
        gapTimer.current = window.setTimeout(() => {
          gapTimer.current = undefined;
          const n = countRef.current + 1;
          if (n < shadowRepeat) {
            setCount(n);
            setPhase('normal');
            v.currentTime = Math.max(0, c.start - pad);
            void v.play();
          } else if (!last) {
            seekTo(i + 1);
          } else {
            setPhase('waiting');
          }
        }, ms);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [videoRef, seekTo]);

  const toggle = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (phase === 'gap') {
      // Tap during the shadowing pause = skip the wait.
      clearGap();
      seekTo(curRef.current + 1);
    } else if (phase === 'waiting') {
      seekTo(curRef.current + 1);
    } else if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  }, [phase, seekTo, videoRef]);

  /** AB loop: first call sets A at the current sentence, second sets B, third clears. */
  const markAb = useCallback(() => {
    const i = Math.max(0, curRef.current);
    setAb((prev) => {
      if (!prev) return [i, i];
      if (prev[0] === prev[1] && i !== prev[0]) return [Math.min(prev[0], i), Math.max(prev[0], i)];
      return null;
    });
  }, []);

  return {
    cur, phase, gapMs, ab, setAb, markAb, repeat,
    seekTo, toggle,
    prev: () => seekTo(curRef.current - 1),
    next: () => seekTo(curRef.current + 1),
    replay: () => seekTo(curRef.current),
  };
}
