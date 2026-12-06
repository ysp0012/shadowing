import { useEffect, useState } from 'react';
import { api, type CueResult, type PlayInfo, type VideoDetail } from './api';
import { Player } from './player/Player';

export const LANG_LABEL: Record<string, string> = { bilingual: '英语·中文', en: '英语', zh: '中文', unknown: '' };

const close = () => (history.length > 1 ? history.back() : (location.hash = '#/'));

/** Player for a video in the NAS library. */
export function PlayerPage({ id, startAt }: { id: string; startAt?: number }) {
  const [video, setVideo] = useState<VideoDetail | null>(null);
  const [play, setPlay] = useState<PlayInfo | null>(null);
  const [subs, setSubs] = useState<CueResult | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');

  useEffect(() => { api.video(id).then(setVideo).catch((e) => setError(e.message)); }, [id]);

  // mkv files are converted once on the server, so poll until ready.
  useEffect(() => {
    let stop = false;
    let timer: number;
    const poll = async () => {
      try {
        const info = await api.play(id);
        if (stop) return;
        setPlay(info);
        if (!info.ready) timer = window.setTimeout(poll, 1000);
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [id]);

  useEffect(() => {
    api.cues(id, picked).then((r) => { setSubs(r); if (!picked.length) setPicked(r.used); }).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, picked.join(',')]);

  const placeholder = error ? <p className="error">{error}</p> : (
    <>
      <p>{play ? '首次播放，正在转换视频格式…' : '加载中…'}</p>
      {play && <div className="bar"><div style={{ width: `${Math.round(play.progress * 100)}%` }} /></div>}
      {play && <p className="muted">{Math.round(play.progress * 100)}%（只需转换一次，之后秒开）</p>}
    </>
  );

  return (
    <Player
      title={video?.name.replace(/\.[^.]+$/, '') ?? ''}
      langLabel={subs ? LANG_LABEL[subs.lang] : undefined}
      src={play?.ready ? play.url : undefined}
      placeholder={placeholder}
      cues={subs?.cues ?? []}
      stateKey={id}
      tracks={video?.tracks}
      picked={picked}
      onPickTracks={setPicked}
      startAt={startAt}
      onClose={close}
    />
  );
}
