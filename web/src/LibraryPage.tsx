import { useEffect, useState } from 'react';
import { api, fmtTime, type Library, type Recent, type VideoSummary } from './api';
import { useMe } from './auth';
import { go } from './App';

export function LibraryPage({ library, dir = '' }: { library?: string; dir?: string }) {
  const [libs, setLibs] = useState<Library[] | null>(null);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.browse>> | null>(null);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const { me } = useMe();

  const reload = () => {
    setError('');
    if (library) api.browse(library, dir).then(setData).catch((e) => setError(e.message));
    else {
      api.libraries().then((r) => { setLibs(r.libraries); setScanning(r.scanning); }).catch((e) => setError(e.message));
      api.recent().then(setRecent).catch(() => {});
    }
  };
  useEffect(reload, [library, dir]);

  const rescan = async () => {
    setScanning(true);
    try { await api.scan(); } catch (e) { setError((e as Error).message); }
    setScanning(false);
    reload();
  };

  const crumbs = dir ? dir.split('/') : [];
  return (
    <div className="library">
      <header className="lib-header">
        <h1 onClick={() => go('')}>影子跟读</h1>
        <div className="actions">
          <button className="btn ghost" onClick={() => go('local')}>打开本地文件</button>
          {me.isAdmin && <button className="btn" onClick={rescan} disabled={scanning}>{scanning ? '扫描中…' : '刷新视频库'}</button>}
          <button className="me-btn" onClick={() => go('me')} title="我的"><span className="avatar sm">{me.avatar}</span><span className="me-name">{me.name}</span></button>
        </div>
      </header>
      {library && (
        <nav className="crumbs">
          <a onClick={() => go('')}>全部</a>
          <span>/</span>
          <a onClick={() => go(`lib/${library}`)}>{library}</a>
          {crumbs.map((c, i) => (
            <span key={i}><span>/</span><a onClick={() => go(`lib/${library}/${crumbs.slice(0, i + 1).join('/')}`)}>{c}</a></span>
          ))}
        </nav>
      )}
      {error && <p className="error">{error}</p>}

      {!library && recent.length > 0 && (
        <>
          <h2 className="section">继续学习</h2>
          <div className="grid">
            {recent.slice(0, 6).map((r) => (
              <div key={r.id} className="card video" onClick={() => go(`play/${r.id}`)}>
                <div className="thumb">
                  <img src={`/api/videos/${r.id}/thumb`} loading="lazy" alt="" />
                  <div className="watched" style={{ width: r.duration ? `${Math.min(100, (r.position / r.duration) * 100)}%` : 0 }} />
                </div>
                <div className="card-title" title={r.name}>{r.name.replace(/\.[^.]+$/, '')}</div>
                <div className="card-meta">{r.library} · 看到 {fmtTime(r.position)}</div>
              </div>
            ))}
          </div>
          <h2 className="section">视频库</h2>
        </>
      )}

      {!library && libs && (
        libs.length ? (
          <div className="grid">
            {libs.map((l) => (
              <div key={l.name} className="card folder" onClick={() => go(`lib/${l.name}`)}>
                <div className="folder-icon">▤</div>
                <div className="card-title">{l.name}</div>
                <div className="card-meta">{l.count} 个视频</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty">{me.isAdmin
            ? <>还没有视频库。到 <a onClick={() => go('me/libraries')}>我的 → 视频库管理</a> 里选择 NAS 上放视频的文件夹。</>
            : '还没有可以看的视频库，请让管理员添加。'}</p>
        )
      )}

      {library && data && (
        <>
          {data.dirs.length > 0 && (
            <div className="grid">
              {data.dirs.map((d) => (
                <div key={d.path} className="card folder" onClick={() => go(`lib/${library}/${d.path}`)}>
                  <div className="folder-icon">▤</div>
                  <div className="card-title">{d.name}</div>
                  <div className="card-meta">{d.count} 个视频</div>
                </div>
              ))}
            </div>
          )}
          <div className="grid">
            {data.videos.map((v) => <VideoCard key={v.id} v={v} />)}
          </div>
          {!data.dirs.length && !data.videos.length && <p className="empty">这个文件夹里没有视频。</p>}
        </>
      )}
    </div>
  );
}

function VideoCard({ v }: { v: VideoSummary }) {
  return (
    <div className={`card video ${v.playback === 'unsupported' ? 'disabled' : ''}`} onClick={() => v.playback !== 'unsupported' && go(`play/${v.id}`)}>
      <div className="thumb">
        <img src={`/api/videos/${v.id}/thumb`} loading="lazy" alt="" onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }} />
        {v.duration > 0 && <span className="duration">{fmtTime(v.duration)}</span>}
      </div>
      <div className="card-title" title={v.name}>{v.name.replace(/\.[^.]+$/, '')}</div>
      <div className="card-meta">
        {v.playback === 'unsupported' && <span className="tag warn">格式不支持</span>}
        {v.playback === 'remux' && <span className="tag">首次播放需转换</span>}
        {v.subtitleCount === 0 ? <span className="tag warn">无字幕</span> : <span className="tag">{v.subtitleCount} 个字幕</span>}
      </div>
    </div>
  );
}
