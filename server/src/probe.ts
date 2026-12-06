import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface ProbeStream {
  index: number;
  codec_type: 'video' | 'audio' | 'subtitle' | string;
  codec_name?: string;
  tags?: Record<string, string>;
  disposition?: Record<string, number>;
}

export interface ProbeResult {
  duration: number;
  formatName: string;
  streams: ProbeStream[];
}

export async function probe(file: string): Promise<ProbeResult> {
  const { stdout } = await run('ffprobe', [
    '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file,
  ], { maxBuffer: 16 * 1024 * 1024 });
  const json = JSON.parse(stdout);
  return {
    duration: Number(json.format?.duration ?? 0),
    formatName: String(json.format?.format_name ?? ''),
    streams: (json.streams ?? []).map((s: any) => ({
      index: s.index, codec_type: s.codec_type, codec_name: s.codec_name,
      tags: s.tags, disposition: s.disposition,
    })),
  };
}

const BROWSER_VIDEO = new Set(['h264', 'hevc']);
const BROWSER_AUDIO = new Set(['aac', 'mp3']);
const TEXT_SUBS = new Set(['subrip', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);

export type Playback = 'direct' | 'remux' | 'unsupported';

/** How the browser can play this file: as-is, after a lossless remux to mp4, or not at all (yet). */
export function playbackMode(p: ProbeResult): Playback {
  const v = p.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!v || !BROWSER_VIDEO.has(v.codec_name ?? '')) return 'unsupported';
  const a = p.streams.find((s) => s.codec_type === 'audio');
  const isMp4 = /mp4|mov/.test(p.formatName);
  // HEVC needs the hvc1 tag for Safari; most files carry hev1, so remux those too.
  if (isMp4 && v.codec_name === 'h264' && (!a || BROWSER_AUDIO.has(a.codec_name ?? ''))) return 'direct';
  return 'remux';
}

export function textSubtitleStreams(p: ProbeResult) {
  return p.streams.filter((s) => s.codec_type === 'subtitle' && TEXT_SUBS.has(s.codec_name ?? ''));
}
