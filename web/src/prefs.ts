import { useEffect, useState } from 'react';

export type Mode = 'continuous' | 'sentence' | 'loop' | 'ab' | 'shadow';
export type Display = 'both' | 'en' | 'zh' | 'none';

export interface Prefs {
  mode: Mode;
  rate: number;
  display: Display;
  /** Blur the subtitle until tapped (listen first, then check). */
  mask: boolean;
  /** Single-sentence loop: times per sentence, 0 = forever. */
  loopTimes: number;
  /** Shadowing: pause length as a multiple of the sentence length. */
  shadowGap: number;
  /** Shadowing: how many times each sentence is played. */
  shadowRepeat: number;
  /** Seconds added before and after each sentence so words are not clipped. */
  pad: number;
}

export const defaultPrefs: Prefs = {
  mode: 'continuous', rate: 1, display: 'both', mask: false,
  loopTimes: 3, shadowGap: 1.2, shadowRepeat: 1, pad: 0.2,
};

export const MODE_LABEL: Record<Mode, string> = {
  continuous: '连续播放', sentence: '逐句播放', loop: '单句循环', ab: 'AB 循环', shadow: '影子跟读模式',
};
export const DISPLAY_LABEL: Record<Display, string> = { both: '显示双语', en: '仅英文', zh: '仅中文', none: '隐藏字幕' };

function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...(initial as object), ...JSON.parse(raw) } as T : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => { localStorage.setItem(key, JSON.stringify(value)); }, [key, value]);
  return [value, setValue];
}

export const usePrefs = () => useStored<Prefs>('prefs', defaultPrefs);

/** Per-video settings: subtitle offset and last position. */
export interface VideoState { offset: number; position: number }
export const useVideoState = (key: string) => useStored<VideoState>(`video:${key}`, { offset: 0, position: 0 });
