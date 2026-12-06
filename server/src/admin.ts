import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config, VIDEO_EXTS } from './config.js';
import { db } from './db.js';
import { libraryInfos, refreshRoots, scan } from './scanner.js';

const roots = () => [config.nasDir, config.mediaDir];

/** Resolve a path and make sure it stays inside the NAS mount (no ../ escapes or symlinks out). */
async function safePath(p: string): Promise<string | null> {
  try {
    const real = await fs.realpath(path.resolve(p));
    for (const r of roots()) {
      const rr = await fs.realpath(r).catch(() => null);
      if (rr && (real === rr || real.startsWith(rr + path.sep))) return real;
    }
  } catch { /* missing */ }
  return null;
}

const adminOnly = (req: FastifyRequest, reply: FastifyReply) => {
  if (!req.user?.is_admin) { reply.code(403).send({ error: '只有管理员可以管理视频库' }); return false; }
  return true;
};

const HIDDEN = /^(\.|@|#recycle$|\$RECYCLE\.BIN$|lost\+found$|System Volume Information$)/i;

export function registerAdmin(app: FastifyInstance) {
  /** Folders the admin can browse: the NAS mount roots that exist. */
  app.get('/api/admin/roots', async (req, reply) => {
    if (!adminOnly(req, reply)) return;
    const out = [];
    for (const r of roots()) if (await safePath(r)) out.push(r);
    return { roots: out, nasDir: config.nasDir };
  });

  /** List sub-folders of a NAS folder, with how many videos sit directly inside. */
  app.get<{ Querystring: { path: string } }>('/api/admin/fs', async (req, reply) => {
    if (!adminOnly(req, reply)) return;
    const dir = await safePath(req.query.path ?? config.nasDir);
    if (!dir) return reply.code(400).send({ error: '这个路径不在 NAS 挂载范围内' });
    const ents = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    const dirs: string[] = [];
    for (const e of ents) {
      if (HIDDEN.test(e.name)) continue;
      if (e.isDirectory() || (e.isSymbolicLink() && (await safePath(path.join(dir, e.name))))) dirs.push(e.name);
    }
    dirs.sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }));
    const videos = ents.filter((e) => e.isFile() && VIDEO_EXTS.has(path.extname(e.name).toLowerCase())).length;
    const parent = (await safePath(path.dirname(dir))) && dir !== (await safePath(config.nasDir)) && dir !== (await safePath(config.mediaDir)) ? path.dirname(dir) : null;
    return { path: dir, parent, dirs, videos };
  });

  app.get('/api/admin/libraries', async (req, reply) => {
    if (!adminOnly(req, reply)) return;
    const count = db.prepare('SELECT COUNT(*) AS n FROM videos WHERE library = ?');
    return (await libraryInfos()).map((l) => ({ ...l, count: (count.get(l.name) as { n: number }).n }));
  });

  app.post<{ Body: { name: string; path: string } }>('/api/admin/libraries', async (req, reply) => {
    if (!adminOnly(req, reply)) return;
    const name = (req.body?.name ?? '').trim().replace(/[/\\]/g, '');
    if (!name) return reply.code(400).send({ error: '请给视频库起个名字' });
    const dir = await safePath(req.body?.path ?? '');
    if (!dir) return reply.code(400).send({ error: '这个文件夹不在 NAS 挂载范围内' });
    const existing = await libraryInfos();
    if (existing.some((l) => l.name === name)) return reply.code(409).send({ error: '已经有同名的视频库了' });
    if (existing.some((l) => l.root === dir)) return reply.code(409).send({ error: '这个文件夹已经是视频库了' });
    db.prepare('INSERT INTO libraries (name, path, created_at) VALUES (?, ?, ?)').run(name, dir, Date.now());
    await refreshRoots();
    void scan().catch(() => {});
    return { ok: true };
  });

  app.delete<{ Params: { name: string } }>('/api/admin/libraries/:name', async (req, reply) => {
    if (!adminOnly(req, reply)) return;
    const r = db.prepare('DELETE FROM libraries WHERE name = ?').run(req.params.name);
    if (!r.changes) return reply.code(400).send({ error: '这个视频库是在 docker-compose 里挂载的，只能在那里移除' });
    await refreshRoots();
    void scan().catch(() => {});
    return { ok: true };
  });
}
