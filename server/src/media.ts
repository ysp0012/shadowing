import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from './config.js';
import type { ProbeResult } from './probe.js';

const run = promisify(execFile);
const remuxDir = () => path.join(config.dataDir, 'cache', 'remux');
const thumbDir = () => path.join(config.dataDir, 'cache', 'thumbs');

export const remuxPath = (id: string) => path.join(remuxDir(), `${id}.mp4`);

interface Job { progress: number; done: Promise<void>; error?: string }
const jobs = new Map<string, Job>();

export async function remuxStatus(id: string): Promise<{ ready: boolean; progress: number; error?: string }> {
  try {
    await fs.access(remuxPath(id));
    return { ready: true, progress: 1 };
  } catch { /* not cached yet */ }
  const job = jobs.get(id);
  if (!job) return { ready: false, progress: 0 };
  return { ready: false, progress: job.progress, error: job.error };
}

/** Pick the English audio track when there are several, else the default/first one. */
function pickAudio(p: ProbeResult) {
  const audios = p.streams.filter((s) => s.codec_type === 'audio');
  return audios.find((s) => /^(en|eng)$/i.test(s.tags?.language ?? ''))
    ?? audios.find((s) => s.disposition?.default) ?? audios[0];
}

/**
 * Lossless remux into a browser-friendly mp4: video copied as-is (HEVC tagged hvc1 for Safari),
 * audio copied when AAC/MP3, otherwise converted to stereo AAC. Runs once per file, then cached.
 */
export function startRemux(id: string, input: string, p: ProbeResult): Job {
  const existing = jobs.get(id);
  if (existing && !existing.error) return existing;
  const video = p.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)!;
  const audio = pickAudio(p);
  const out = remuxPath(id);
  const tmp = `${out}.part.mp4`;
  const args = ['-v', 'error', '-y', '-i', input, '-map', `0:${video.index}`];
  if (audio) args.push('-map', `0:${audio.index}`);
  args.push('-c:v', 'copy');
  if (video.codec_name === 'hevc') args.push('-tag:v', 'hvc1');
  if (audio) {
    if (['aac', 'mp3'].includes(audio.codec_name ?? '')) args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2');
  }
  args.push('-sn', '-dn', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', tmp);

  const job: Job = { progress: 0, done: Promise.resolve() };
  job.done = (async () => {
    await fs.mkdir(remuxDir(), { recursive: true });
    await new Promise<void>((resolve, reject) => {
      const ff = spawn('ffmpeg', args);
      let stderr = '';
      ff.stdout.on('data', (d: Buffer) => {
        const m = /out_time_us=(\d+)/.exec(d.toString());
        if (m && p.duration > 0) job.progress = Math.min(0.99, Number(m[1]) / 1e6 / p.duration);
      });
      ff.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
      ff.on('error', reject);
      ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.trim().slice(-500) || `ffmpeg exited ${code}`))));
    });
    await fs.rename(tmp, out);
    job.progress = 1;
    jobs.delete(id);
    void pruneCache();
  })().catch(async (e: Error) => {
    job.error = e.message;
    await fs.rm(tmp, { force: true });
  });
  jobs.set(id, job);
  return job;
}

/** Keep the remux cache under CACHE_LIMIT_GB, deleting least recently played files first. */
export async function pruneCache() {
  const dir = remuxDir();
  const names = (await fs.readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith('.mp4') && !n.includes('.part'));
  const files = await Promise.all(names.map(async (n) => {
    const st = await fs.stat(path.join(dir, n));
    return { n, size: st.size, used: st.mtimeMs };
  }));
  let total = files.reduce((s, f) => s + f.size, 0);
  const limit = config.cacheLimitGb * 1024 ** 3;
  for (const f of files.sort((a, b) => a.used - b.used)) {
    if (total <= limit) break;
    await fs.rm(path.join(dir, f.n), { force: true });
    total -= f.size;
  }
}

export async function touch(file: string) {
  const now = new Date();
  await fs.utimes(file, now, now).catch(() => {});
}

export async function thumbnail(id: string, input: string, duration: number): Promise<string> {
  const out = path.join(thumbDir(), `${id}.jpg`);
  try {
    await fs.access(out);
    return out;
  } catch { /* make it */ }
  await fs.mkdir(thumbDir(), { recursive: true });
  const at = duration > 0 ? Math.min(duration * 0.1, 120) : 5;
  await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), '-i', input, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', out], { timeout: 60_000 });
  return out;
}
