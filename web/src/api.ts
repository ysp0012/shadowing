export interface Library { name: string; count: number }
export interface VideoSummary {
  id: string; name: string; dir: string; size: number; duration: number;
  playback: 'direct' | 'remux' | 'unsupported'; subtitleCount: number;
}
export interface Track { id: string; kind: 'external' | 'embedded'; label: string; langHint?: string }
export interface VideoDetail extends VideoSummary { library: string; relPath: string; tracks: Track[] }
export interface Cue { i: number; start: number; end: number; en: string; zh: string }
export interface CueResult { cues: Cue[]; lang: 'bilingual' | 'en' | 'zh' | 'unknown'; used: string[] }
export interface PlayInfo { ready: boolean; progress: number; url: string; error?: string }

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `请求失败（${res.status}）`);
  return body as T;
}

export const api = {
  libraries: () => get<{ libraries: Library[]; scanning: boolean }>('/api/libraries'),
  browse: (library: string, dir: string) =>
    get<{ dirs: { name: string; path: string; count: number }[]; videos: VideoSummary[] }>(
      `/api/browse?library=${encodeURIComponent(library)}&dir=${encodeURIComponent(dir)}`),
  video: (id: string) => get<VideoDetail>(`/api/videos/${id}`),
  play: (id: string) => get<PlayInfo>(`/api/videos/${id}/play`),
  cues: (id: string, tracks: string[] = []) =>
    get<CueResult>(`/api/videos/${id}/cues${tracks.length ? `?tracks=${tracks.join(',')}` : ''}`),
  scan: () => get<{ videos: number }>('/api/scan', { method: 'POST' }),
};

export function fmtTime(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${String(h).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}
