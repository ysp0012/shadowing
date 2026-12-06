import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { db } from './db.js';
import { playbackMode, type ProbeResult } from './probe.js';
import { isScanning, libraryRoot, listLibraries, refreshRoots, scan } from './scanner.js';
import { registerAdmin } from './admin.js';
import { remuxPath, remuxStatus, startRemux, thumbnail, touch } from './media.js';
import { autoCues, combineTracks, type SubTrack } from './subtitles/tracks.js';
import { canSee, registerAuth, type User } from './auth.js';
import { registerDict } from './dict.js';
import { registerUserData } from './userdata.js';

interface VideoRow {
  id: string; library: string; rel_path: string; dir: string; name: string;
  size: number; mtime: number; probe: string | null; subtitles: string;
}

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' } });

const hasWeb = fs.existsSync(path.join(config.webDir, 'index.html'));
await app.register(fastifyStatic, {
  root: hasWeb ? config.webDir : config.dataDir,
  serve: hasWeb,
  wildcard: false,
});

registerAuth(app);
registerDict(app);
registerUserData(app);
registerAdmin(app);
await refreshRoots();

const getVideo = db.prepare('SELECT * FROM videos WHERE id = ?');

function load(id: string, user: User | undefined) {
  const row = getVideo.get(id) as VideoRow | undefined;
  if (!row || !canSee(user, row.library)) return null;
  const probe = row.probe ? (JSON.parse(row.probe) as ProbeResult) : null;
  const libRoot = libraryRoot(row.library);
  if (!libRoot) return null;
  return {
    row, probe, libRoot,
    abs: path.join(libRoot, row.rel_path),
    tracks: JSON.parse(row.subtitles) as SubTrack[],
    playback: probe ? playbackMode(probe) : ('unsupported' as const),
  };
}

const summary = (r: VideoRow) => {
  const probe = r.probe ? (JSON.parse(r.probe) as ProbeResult) : null;
  const tracks = JSON.parse(r.subtitles) as SubTrack[];
  return {
    id: r.id, name: r.name, dir: r.dir, size: r.size,
    duration: probe?.duration ?? 0,
    playback: probe ? playbackMode(probe) : 'unsupported',
    subtitleCount: tracks.length,
  };
};

const notFound = (reply: FastifyReply) => reply.code(404).send({ error: '找不到这个视频，可能已被移动或删除，请刷新视频库' });

app.get('/api/health', async () => ({ ok: true }));

app.get('/api/all-libraries', async (req, reply) => {
  if (!req.user?.is_admin) return reply.code(403).send({ error: '只有管理员可以这样做' });
  return { libraries: await listLibraries() };
});

app.get('/api/libraries', async (req) => {
  const names = (await listLibraries()).filter((n) => canSee(req.user, n));
  const count = db.prepare('SELECT COUNT(*) AS n FROM videos WHERE library = ?');
  return { libraries: names.map((name) => ({ name, count: (count.get(name) as { n: number }).n })), scanning: isScanning() };
});

app.get<{ Querystring: { library: string; dir?: string } }>('/api/browse', async (req, reply) => {
  const { library } = req.query;
  if (!canSee(req.user, library)) return reply.code(403).send({ error: '没有权限查看这个视频库' });
  const dir = (req.query.dir ?? '').replace(/^\/+|\/+$/g, '');
  const rows = db.prepare('SELECT * FROM videos WHERE library = ? ORDER BY rel_path').all(library) as unknown as VideoRow[];
  const prefix = dir ? `${dir}/` : '';
  const dirs = new Map<string, number>();
  const videos = [];
  for (const r of rows) {
    if (r.dir === dir) videos.push(summary(r));
    else if (!dir || r.dir.startsWith(prefix)) {
      const child = r.dir.slice(prefix.length).split('/')[0];
      dirs.set(child, (dirs.get(child) ?? 0) + 1);
    }
  }
  return {
    library, dir,
    dirs: [...dirs].sort(([a], [b]) => a.localeCompare(b, 'zh', { numeric: true }))
      .map(([name, count]) => ({ name, path: prefix + name, count })),
    videos: videos.sort((a, b) => a.name.localeCompare(b.name, 'zh', { numeric: true })),
  };
});

app.get<{ Params: { id: string } }>('/api/videos/:id', async (req, reply) => {
  const v = load(req.params.id, req.user);
  if (!v) return notFound(reply);
  return {
    ...summary(v.row), library: v.row.library, relPath: v.row.rel_path,
    tracks: v.tracks.map(({ id, kind, label, langHint }) => ({ id, kind, label, langHint })),
  };
});

/** Tell the player which URL to load, starting a remux when needed. Poll until ready. */
app.get<{ Params: { id: string } }>('/api/videos/:id/play', async (req, reply) => {
  const v = load(req.params.id, req.user);
  if (!v) return notFound(reply);
  if (v.playback === 'direct') return { ready: true, progress: 1, url: `/api/videos/${v.row.id}/file` };
  if (v.playback === 'unsupported' || !v.probe) {
    return reply.code(415).send({ error: '这个视频的编码浏览器暂不支持（需要 H.264 或 HEVC）' });
  }
  const status = await remuxStatus(v.row.id);
  if (!status.ready && !status.error) startRemux(v.row.id, v.abs, v.probe);
  if (status.error) {
    startRemux(v.row.id, v.abs, v.probe); // retry once on next poll
    return reply.code(500).send({ error: `转换失败：${status.error}` });
  }
  return { ...status, url: `/api/videos/${v.row.id}/remuxed` };
});

app.get<{ Params: { id: string } }>('/api/videos/:id/file', async (req, reply) => {
  const v = load(req.params.id, req.user);
  if (!v) return notFound(reply);
  return reply.sendFile(v.row.rel_path, v.libRoot);
});

app.get<{ Params: { id: string } }>('/api/videos/:id/remuxed', async (req, reply) => {
  if (!load(req.params.id, req.user)) return notFound(reply);
  const file = remuxPath(req.params.id);
  if (!fs.existsSync(file)) return notFound(reply);
  await touch(file);
  return reply.sendFile(path.basename(file), path.dirname(file));
});

app.get<{ Params: { id: string } }>('/api/videos/:id/thumb', async (req, reply) => {
  const v = load(req.params.id, req.user);
  if (!v) return notFound(reply);
  try {
    const file = await thumbnail(v.row.id, v.abs, v.probe?.duration ?? 0);
    reply.header('cache-control', 'public, max-age=604800');
    return reply.sendFile(path.basename(file), path.dirname(file));
  } catch {
    return reply.code(404).send();
  }
});

/** Sentences for the player. `tracks` = comma-separated track ids; omitted = automatic choice. */
app.get<{ Params: { id: string }; Querystring: { tracks?: string } }>('/api/videos/:id/cues', async (req, reply) => {
  const v = load(req.params.id, req.user);
  if (!v) return notFound(reply);
  const ids = (req.query.tracks ?? '').split(',').filter(Boolean);
  if (!ids.length) return autoCues(v.row.id, v.abs, v.libRoot, v.tracks);
  const picked = ids.map((id) => v.tracks.find((t) => t.id === id)).filter((t): t is SubTrack => !!t).slice(0, 2);
  if (!picked.length) return reply.code(400).send({ error: '字幕轨道不存在' });
  return combineTracks(v.row.id, v.abs, v.libRoot, picked);
});

app.post('/api/scan', async (req, reply) => {
  if (!req.user?.is_admin) return reply.code(403).send({ error: '只有管理员可以刷新视频库' });
  return scan();
});
app.get('/api/scan', async () => ({ scanning: isScanning() }));

// Single-page app: unknown non-API paths get index.html.
app.setNotFoundHandler((req, reply) => {
  if (hasWeb && req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
  return reply.code(404).send({ error: 'Not found' });
});

await app.listen({ port: config.port, host: config.host });
app.log.info(`nas: ${config.nasDir}  media: ${config.mediaDir}  data: ${config.dataDir}  web: ${hasWeb ? config.webDir : '(not built)'}`);

scan().then((s) => app.log.info(s, 'initial scan done')).catch((e) => app.log.error(e, 'scan failed'));
if (config.scanIntervalMin > 0) {
  setInterval(() => scan().catch((e) => app.log.error(e, 'scan failed')), config.scanIntervalMin * 60_000).unref();
}
