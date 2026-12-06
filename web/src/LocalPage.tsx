import { useEffect, useState } from 'react';
import type { Cue } from './api';
import { Player } from './player/Player';
import { Icon } from './player/icons';
import { go } from './App';
import { LANG_LABEL } from './PlayerPage';
import { decodeText } from '../../server/src/subtitles/decode';
import { parseSubtitle } from '../../server/src/subtitles/parse';
import { detectLang, mergeTracks, toCues } from '../../server/src/subtitles/bilingual';

async function readSubs(files: File[]): Promise<{ cues: Cue[]; lang: string }> {
  const loaded = await Promise.all(files.slice(0, 2).map(async (f) => {
    const text = decodeText(new Uint8Array(await f.arrayBuffer()));
    const cues = toCues(parseSubtitle(text, f.name.slice(f.name.lastIndexOf('.'))));
    return { cues, lang: detectLang(cues) };
  }));
  if (!loaded.length) return { cues: [], lang: 'unknown' };
  if (loaded.length === 1) return loaded[0];
  const en = loaded.find((l) => l.lang === 'en' || l.lang === 'bilingual') ?? loaded[0];
  const other = loaded.find((l) => l !== en)!;
  return { cues: mergeTracks(en.cues, other.cues), lang: 'bilingual' };
}

/** Play a video and subtitles from this device without uploading them. */
export function LocalPage() {
  const [video, setVideo] = useState<File | null>(null);
  const [subFiles, setSubFiles] = useState<File[]>([]);
  const [url, setUrl] = useState('');
  const [subs, setSubs] = useState<{ cues: Cue[]; lang: string } | null>(null);
  const [error, setError] = useState('');
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!video) return;
    const u = URL.createObjectURL(video);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [video]);

  useEffect(() => {
    setError('');
    readSubs(subFiles).then(setSubs).catch(() => setError('字幕文件读取失败，请确认是 srt / ass / vtt 格式'));
  }, [subFiles]);

  if (started && video && url) {
    return (
      <Player
        title={video.name.replace(/\.[^.]+$/, '')}
        langLabel={subs ? LANG_LABEL[subs.lang] : undefined}
        src={url}
        cues={subs?.cues ?? []}
        stateKey={`local:${video.name}:${video.size}`}
        onClose={() => setStarted(false)}
      />
    );
  }

  return (
    <div className="library local">
      <header className="lib-header">
        <button className="icon" onClick={() => go('')} aria-label="返回"><Icon name="back" /></button>
        <h1>打开本地文件</h1>
        <span />
      </header>
      <p className="muted">直接在这台设备上播放，文件不会上传到 NAS。mp4 基本都能播；mkv 在 iPhone 和 iPad 上通常不行，建议放进 NAS 视频库。</p>
      <label className="file-pick">
        <span>1. 选择视频</span>
        <input type="file" accept="video/*,.mkv" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
        {video && <em>{video.name}</em>}
      </label>
      <label className="file-pick">
        <span>2. 选择字幕（可选，最多两个，例如英文 + 中文）</span>
        <input type="file" accept=".srt,.ass,.ssa,.vtt" multiple onChange={(e) => setSubFiles([...(e.target.files ?? [])])} />
        {subs && subFiles.length > 0 && <em>{subs.cues.length} 句 · {LANG_LABEL[subs.lang] || '未识别语言'}</em>}
      </label>
      {error && <p className="error">{error}</p>}
      <button className="btn" disabled={!video} onClick={() => setStarted(true)}>开始练习</button>
    </div>
  );
}
