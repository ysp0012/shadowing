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

export interface Me { id: number; name: string; avatar: string; isAdmin: boolean; libraries: string[] | null; hasPassword: boolean }
export interface Member { id: number; name: string; avatar: string; hasPassword: boolean }
export interface DictEntry { word: string; phonetic: string; meanings: string[]; tags: string[]; stars: number; oxford: boolean }
export interface DictResult { query: string; entry: DictEntry | null; base: DictEntry | null }
export interface Favorite { id: number; video_key: string; video_name: string; cue_i: number; start: number; end: number; en: string; zh: string; note: string; created_at: number }
export interface Word { id: number; word: string; phonetic: string; translation: string; context_en: string; context_zh: string; video_key: string; video_name: string; start: number; created_at: number }
export interface AdminLibrary { name: string; root: string; source: 'ui' | 'mount'; count: number }
export interface FsListing { path: string; parent: string | null; dirs: string[]; videos: number }
export interface Recent { id: string; name: string; library: string; position: number; duration: number; updatedAt: number }

/** Fired when the session has expired so the app can show the login screen. */
export const authEvents = new EventTarget();

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/')) authEvents.dispatchEvent(new Event('logout'));
  if (!res.ok) throw new Error(body.error ?? `请求失败（${res.status}）`);
  return body as T;
}

const send = <T>(method: string, url: string, body?: unknown) =>
  get<T>(url, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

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
  adminRoots: () => get<{ roots: string[]; nasDir: string }>('/api/admin/roots'),
  adminFs: (path: string) => get<FsListing>(`/api/admin/fs?path=${encodeURIComponent(path)}`),
  adminLibraries: () => get<AdminLibrary[]>('/api/admin/libraries'),
  addLibrary: (name: string, path: string) => send<{ ok: true }>('POST', '/api/admin/libraries', { name, path }),
  removeLibrary: (name: string) => send<{ ok: true }>('DELETE', `/api/admin/libraries/${encodeURIComponent(name)}`),
  allLibraries: () => get<{ libraries: string[] }>('/api/all-libraries'),

  members: () => get<{ setup: boolean; members: Member[] }>('/api/auth/members'),
  me: () => get<Me>('/api/auth/me'),
  setup: (name: string, password: string) => send<{ ok: true }>('POST', '/api/auth/setup', { name, password }),
  login: (id: number, password: string) => send<Me>('POST', '/api/auth/login', { id, password }),
  logout: () => send<{ ok: true }>('POST', '/api/auth/logout'),
  listMembers: () => get<Me[]>('/api/members'),
  addMember: (m: { name: string; password?: string; libraries?: string[] | null }) => send<Me>('POST', '/api/members', m),
  updateMember: (id: number, m: { name?: string; avatar?: string; password?: string | null; libraries?: string[] | null }) => send<Me>('PATCH', `/api/members/${id}`, m),
  deleteMember: (id: number) => send<{ ok: true }>('DELETE', `/api/members/${id}`),

  dict: (word: string) => get<DictResult>(`/api/dict/${encodeURIComponent(word)}`),

  progress: (key: string) => get<{ position: number; offset: number }>(`/api/progress/${encodeURIComponent(key)}`),
  saveProgress: (key: string, p: { position?: number; offset?: number; cueIndex?: number }) =>
    send<{ ok: true }>('PUT', `/api/progress/${encodeURIComponent(key)}`, p),
  recent: () => get<Recent[]>('/api/recent'),

  favorites: (video?: string) => get<Favorite[]>(`/api/favorites${video ? `?video=${encodeURIComponent(video)}` : ''}`),
  addFavorite: (f: { videoKey: string; videoName: string; cueI: number; start: number; end: number; en: string; zh: string; note?: string }) =>
    send<Favorite>('POST', '/api/favorites', f),
  noteFavorite: (id: number, note: string) => send<{ ok: true }>('PATCH', `/api/favorites/${id}`, { note }),
  removeFavorite: (id: number) => send<{ ok: true }>('DELETE', `/api/favorites/${id}`),

  words: () => get<Word[]>('/api/words'),
  word: (w: string) => get<Word | null>(`/api/words/${encodeURIComponent(w)}`),
  addWord: (w: { word: string; phonetic?: string; translation?: string; contextEn?: string; contextZh?: string; videoKey?: string; videoName?: string; start?: number }) =>
    send<Word>('POST', '/api/words', w),
  removeWord: (w: string) => send<{ ok: true }>('DELETE', `/api/words/${encodeURIComponent(w)}`),
};

/** Read a word aloud with the browser's built-in voices. */
export function speak(text: string, lang: 'en-US' | 'en-GB' = 'en-US', rate = 0.9) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = rate;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-') === lang);
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

export function fmtTime(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${String(h).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}
