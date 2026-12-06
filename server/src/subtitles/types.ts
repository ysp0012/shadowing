export interface RawCue {
  start: number; // seconds
  end: number;
  lines: string[];
}

/** One sentence as the player uses it. */
export interface Cue {
  i: number;
  start: number;
  end: number;
  en: string;
  zh: string;
}

export type SubLang = 'bilingual' | 'en' | 'zh' | 'unknown';
