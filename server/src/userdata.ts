import type { FastifyInstance } from 'fastify';
import { db } from './db.js';

/** Per-member data: playback progress, favourite sentences and the vocabulary list. */
export function registerUserData(app: FastifyInstance) {
  app.get<{ Params: { key: string } }>('/api/progress/:key', async (req) => {
    const row = db.prepare('SELECT position, offset FROM progress WHERE user_id = ? AND video_key = ?').get(req.user!.id, req.params.key);
    return row ?? { position: 0, offset: 0 };
  });

  app.put<{ Params: { key: string }; Body: { position?: number; offset?: number; cueIndex?: number } }>('/api/progress/:key', async (req) => {
    const b = req.body ?? {};
    db.prepare(`INSERT INTO progress (user_id, video_key, position, offset, cue_index, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, video_key) DO UPDATE SET
        position = COALESCE(?, position), offset = COALESCE(?, offset), cue_index = COALESCE(?, cue_index), updated_at = excluded.updated_at`)
      .run(req.user!.id, req.params.key, b.position ?? 0, b.offset ?? 0, b.cueIndex ?? 0, Date.now(),
        b.position ?? null, b.offset ?? null, b.cueIndex ?? null);
    return { ok: true };
  });

  /** Recently watched library videos for the home page. */
  app.get('/api/recent', async (req) => {
    const rows = db.prepare(`SELECT p.video_key AS id, p.position, p.updated_at, v.name, v.probe, v.library
      FROM progress p JOIN videos v ON v.id = p.video_key WHERE p.user_id = ? ORDER BY p.updated_at DESC LIMIT 12`)
      .all(req.user!.id) as { id: string; position: number; updated_at: number; name: string; probe: string | null; library: string }[];
    return rows.map((r) => ({
      id: r.id, name: r.name, library: r.library, position: r.position, updatedAt: r.updated_at,
      duration: r.probe ? Number(JSON.parse(r.probe).duration) || 0 : 0,
    }));
  });

  // ---- favourite sentences ----
  app.get<{ Querystring: { video?: string } }>('/api/favorites', async (req) => {
    if (req.query.video) {
      return db.prepare('SELECT * FROM favorites WHERE user_id = ? AND video_key = ? ORDER BY cue_i').all(req.user!.id, req.query.video);
    }
    return db.prepare('SELECT * FROM favorites WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  });

  app.post<{ Body: { videoKey: string; videoName: string; cueI: number; start: number; end: number; en: string; zh: string; note?: string } }>(
    '/api/favorites', async (req) => {
      const b = req.body;
      db.prepare(`INSERT INTO favorites (user_id, video_key, video_name, cue_i, start, end, en, zh, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, video_key, cue_i) DO UPDATE SET note = excluded.note`)
        .run(req.user!.id, b.videoKey, b.videoName, b.cueI, b.start, b.end, b.en, b.zh, b.note ?? '', Date.now());
      return db.prepare('SELECT * FROM favorites WHERE user_id = ? AND video_key = ? AND cue_i = ?').get(req.user!.id, b.videoKey, b.cueI);
    });

  app.patch<{ Params: { id: string }; Body: { note: string } }>('/api/favorites/:id', async (req) => {
    db.prepare('UPDATE favorites SET note = ? WHERE id = ? AND user_id = ?').run(req.body?.note ?? '', Number(req.params.id), req.user!.id);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/favorites/:id', async (req) => {
    db.prepare('DELETE FROM favorites WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
    return { ok: true };
  });

  // ---- vocabulary list ----
  app.get('/api/words', async (req) =>
    db.prepare('SELECT * FROM words WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id));

  app.get<{ Params: { word: string } }>('/api/words/:word', async (req) =>
    db.prepare('SELECT * FROM words WHERE user_id = ? AND word = ?').get(req.user!.id, req.params.word) ?? null);

  app.post<{ Body: { word: string; phonetic?: string; translation?: string; contextEn?: string; contextZh?: string; videoKey?: string; videoName?: string; start?: number } }>(
    '/api/words', async (req) => {
      const b = req.body;
      db.prepare(`INSERT INTO words (user_id, word, phonetic, translation, context_en, context_zh, video_key, video_name, start, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, word) DO NOTHING`)
        .run(req.user!.id, b.word, b.phonetic ?? '', b.translation ?? '', b.contextEn ?? '', b.contextZh ?? '',
          b.videoKey ?? '', b.videoName ?? '', b.start ?? 0, Date.now());
      return db.prepare('SELECT * FROM words WHERE user_id = ? AND word = ?').get(req.user!.id, b.word);
    });

  app.delete<{ Params: { word: string } }>('/api/words/:word', async (req) => {
    db.prepare('DELETE FROM words WHERE user_id = ? AND word = ?').run(req.user!.id, req.params.word);
    return { ok: true };
  });
}
