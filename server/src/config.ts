import path from 'node:path';

export const config = {
  port: Number(process.env.PORT ?? 8080),
  host: process.env.HOST ?? '0.0.0.0',
  /** Each sub-folder of MEDIA_DIR is shown as one library. Mount NAS folders here read-only. */
  mediaDir: path.resolve(process.env.MEDIA_DIR ?? '/media'),
  /** Whole NAS mounted read-only here; the admin picks library folders under it in the web UI. */
  nasDir: path.resolve(process.env.NAS_DIR ?? '/nas'),
  /** Writable folder for the database and caches. */
  dataDir: path.resolve(process.env.DATA_DIR ?? '/data'),
  /** Max size of the remux cache in GB; oldest files are removed first. */
  cacheLimitGb: Number(process.env.CACHE_LIMIT_GB ?? 50),
  /** Minutes between automatic library rescans (0 = only on startup / manual). */
  scanIntervalMin: Number(process.env.SCAN_INTERVAL_MIN ?? 30),
  /** Offline dictionary built from ECDICT (see scripts/build-dict.mjs). */
  dictPath: process.env.DICT_PATH ?? '',
  webDir: path.resolve(process.env.WEB_DIR ?? path.join(import.meta.dirname, '../../web/dist')),
};

export const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.mov', '.mkv', '.webm', '.avi', '.ts']);
export const SUB_EXTS = new Set(['.srt', '.vtt', '.ass', '.ssa']);
