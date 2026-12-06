import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { db } from './db.js';

export interface User {
  id: number;
  name: string;
  avatar: string;
  is_admin: number;
  libraries: string | null;
  password?: string | null;
}

declare module 'fastify' {
  interface FastifyRequest { user?: User }
}

const COOKIE = 'sid';
const YEAR = 365 * 24 * 3600;

function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
}

function checkPassword(pw: string, stored: string | null | undefined): boolean {
  if (!stored) return true; // member without a password
  const [salt, hash] = stored.split(':');
  const got = crypto.scryptSync(pw, salt, 32);
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'));
}

function readCookie(req: FastifyRequest, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export const publicUser = (u: User) => ({
  id: u.id, name: u.name, avatar: u.avatar, isAdmin: !!u.is_admin,
  libraries: u.libraries ? (JSON.parse(u.libraries) as string[]) : null,
  hasPassword: !!u.password,
});

/** Whether this member may see a library (admins and members without a restriction see all). */
export function canSee(user: User | undefined, library: string): boolean {
  if (!user) return false;
  if (user.is_admin || !user.libraries) return true;
  return (JSON.parse(user.libraries) as string[]).includes(library);
}

const userCount = () => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;

function startSession(reply: FastifyReply, userId: number) {
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, Date.now());
  reply.header('set-cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${YEAR}`);
}

const requireAdmin = (req: FastifyRequest, reply: FastifyReply) => {
  if (!req.user?.is_admin) { reply.code(403).send({ error: '只有管理员可以这样做' }); return false; }
  return true;
};

const AVATARS = ['🐼', '🦊', '🐯', '🐨', '🐸', '🐵', '🐰', '🐻', '🐧', '🦁'];

export function registerAuth(app: FastifyInstance) {
  // Optional: pre-create the administrator from docker-compose (ADMIN_NAME / ADMIN_PASSWORD) on first start.
  if (userCount() === 0 && process.env.ADMIN_PASSWORD) {
    db.prepare('INSERT INTO users (name, avatar, password, is_admin, created_at) VALUES (?, ?, ?, 1, ?)')
      .run(process.env.ADMIN_NAME?.trim() || '管理员', AVATARS[0], hashPassword(process.env.ADMIN_PASSWORD), Date.now());
  }

  // Every API call except login needs a session cookie.
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/') || req.url.startsWith('/api/auth/') || req.url === '/api/health') return;
    const token = readCookie(req, COOKIE);
    const user = token
      ? (db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token) as User | undefined)
      : undefined;
    if (!user) return reply.code(401).send({ error: '请先登录' });
    req.user = user;
  });

  /** Login screen data: the member list, or setup mode when nobody exists yet. */
  app.get('/api/auth/members', async () => ({
    setup: userCount() === 0,
    members: (db.prepare('SELECT * FROM users ORDER BY id').all() as unknown as User[])
      .map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, hasPassword: !!u.password })),
  }));

  app.get('/api/auth/me', async (req, reply) => {
    const token = readCookie(req, COOKIE);
    const user = token
      ? (db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token) as User | undefined)
      : undefined;
    if (!user) return reply.code(401).send({ error: '请先登录' });
    return publicUser(user);
  });

  /** First run: create the administrator account. */
  app.post<{ Body: { name: string; password?: string } }>('/api/auth/setup', async (req, reply) => {
    if (userCount() > 0) return reply.code(409).send({ error: '已经设置过管理员了' });
    const name = (req.body?.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: '请填写名字' });
    const pw = req.body.password ? hashPassword(req.body.password) : null;
    const r = db.prepare('INSERT INTO users (name, avatar, password, is_admin, created_at) VALUES (?, ?, ?, 1, ?)')
      .run(name, AVATARS[0], pw, Date.now());
    startSession(reply, Number(r.lastInsertRowid));
    return { ok: true };
  });

  app.post<{ Body: { id: number; password?: string } }>('/api/auth/login', async (req, reply) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.body?.id) as User | undefined;
    if (!user || !checkPassword(req.body.password ?? '', user.password)) {
      await new Promise((r) => setTimeout(r, 500)); // slow down guessing
      return reply.code(401).send({ error: '密码不对' });
    }
    startSession(reply, user.id);
    return publicUser(user);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = readCookie(req, COOKIE);
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    reply.header('set-cookie', `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
    return { ok: true };
  });

  // ---- member management (admin) ----
  app.get('/api/members', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return (db.prepare('SELECT * FROM users ORDER BY id').all() as unknown as User[]).map(publicUser);
  });

  app.post<{ Body: { name: string; password?: string; avatar?: string; libraries?: string[] | null } }>('/api/members', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const name = (req.body?.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: '请填写名字' });
    if (db.prepare('SELECT 1 FROM users WHERE name = ?').get(name)) return reply.code(409).send({ error: '这个名字已经有了' });
    const avatar = req.body.avatar || AVATARS[userCount() % AVATARS.length];
    const r = db.prepare('INSERT INTO users (name, avatar, password, libraries, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(name, avatar, req.body.password ? hashPassword(req.body.password) : null,
        req.body.libraries ? JSON.stringify(req.body.libraries) : null, Date.now());
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid) as unknown as User);
  });

  /** Admins edit anyone; members may change only their own name, avatar and password. */
  app.patch<{ Params: { id: string }; Body: { name?: string; avatar?: string; password?: string | null; libraries?: string[] | null } }>(
    '/api/members/:id', async (req, reply) => {
      const id = Number(req.params.id);
      const self = req.user!.id === id;
      if (!self && !req.user!.is_admin) return reply.code(403).send({ error: '没有权限' });
      const b = req.body ?? {};
      if (b.name !== undefined) {
        const name = b.name.trim();
        if (!name) return reply.code(400).send({ error: '名字不能为空' });
        if (db.prepare('SELECT 1 FROM users WHERE name = ? AND id != ?').get(name, id)) return reply.code(409).send({ error: '这个名字已经有了' });
        db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, id);
      }
      if (b.avatar !== undefined) db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(b.avatar, id);
      if (b.password !== undefined) db.prepare('UPDATE users SET password = ? WHERE id = ?').run(b.password ? hashPassword(b.password) : null, id);
      if (b.libraries !== undefined && req.user!.is_admin) {
        db.prepare('UPDATE users SET libraries = ? WHERE id = ?').run(b.libraries ? JSON.stringify(b.libraries) : null, id);
      }
      return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as User);
    });

  app.delete<{ Params: { id: string } }>('/api/members/:id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const id = Number(req.params.id);
    if (id === req.user!.id) return reply.code(400).send({ error: '不能删除自己' });
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true };
  });
}
