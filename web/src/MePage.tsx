import { useEffect, useMemo, useState } from 'react';
import { api, fmtTime, speak, type AdminLibrary, type Favorite, type FsListing, type Me, type Word } from './api';
import { useMe } from './auth';
import { go } from './App';
import { Icon } from './player/icons';

const AVATARS = ['🐼', '🦊', '🐯', '🐨', '🐸', '🐵', '🐰', '🐻', '🐧', '🦁', '🐱', '🐶', '🦄', '🐳', '🌻', '⭐'];
const TABS = [['words', '生词本'], ['favorites', '收藏句子'], ['account', '账号']] as const;

const playLink = (key: string, start: number) => (key && !key.startsWith('local:') ? () => go(`play/${key}/${start.toFixed(2)}`) : undefined);

export function MePage({ tab = 'words' }: { tab?: string }) {
  const { me } = useMe();
  return (
    <div className="library me">
      <header className="lib-header">
        <button className="icon" onClick={() => go('')} aria-label="返回"><Icon name="back" /></button>
        <h1><span className="avatar sm">{me.avatar}</span> {me.name}</h1>
        <span />
      </header>
      <nav className="tabs">
        {TABS.map(([k, label]) => <a key={k} className={tab === k ? 'on' : ''} onClick={() => go(`me/${k}`)}>{label}</a>)}
        {me.isAdmin && <a className={tab === 'libraries' ? 'on' : ''} onClick={() => go('me/libraries')}>视频库管理</a>}
      </nav>
      {tab === 'words' && <WordsTab />}
      {tab === 'favorites' && <FavoritesTab />}
      {tab === 'account' && <AccountTab />}
      {tab === 'libraries' && me.isAdmin && <LibrariesTab />}
    </div>
  );
}

function WordsTab() {
  const [words, setWords] = useState<Word[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => { api.words().then(setWords).catch(() => setWords([])); }, []);
  const list = useMemo(() => (words ?? []).filter((w) => !q || w.word.includes(q.toLowerCase()) || w.translation.includes(q)), [words, q]);

  const remove = async (w: Word) => { await api.removeWord(w.word); setWords((ws) => ws!.filter((x) => x.id !== w.id)); };
  const exportCsv = () => {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = [['单词', '音标', '释义', '例句', '例句翻译', '来源'], ...(words ?? []).map((w) => [w.word, w.phonetic, w.translation, w.context_en, w.context_zh, w.video_name])];
    const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '生词本.csv';
    a.click();
  };

  if (!words) return <p className="muted">加载中…</p>;
  if (!words.length) return <p className="empty">生词本是空的。看视频时点字幕里的单词，再点卡片上的 ☆ 就能加进来。</p>;
  return (
    <>
      <div className="toolbar">
        <input className="search" placeholder="搜索单词或释义" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted small">{words.length} 个单词</span>
        <button className="btn ghost" onClick={exportCsv}>导出 CSV</button>
      </div>
      <div className="list">
        {list.map((w) => {
          const open = playLink(w.video_key, w.start);
          return (
            <div key={w.id} className="item">
              <div className="item-head">
                <b className="word">{w.word}</b>
                {w.phonetic && <span className="muted">[{w.phonetic}]</span>}
                <button className="say" onClick={() => speak(w.word)}>🔊</button>
                <span className="spacer" />
                <button className="icon small-btn" onClick={() => remove(w)} title="删除">✕</button>
              </div>
              <div className="tr">{w.translation}</div>
              {w.context_en && (
                <div className={`ctx ${open ? 'link' : ''}`} onClick={open}>
                  <div>{w.context_en}</div>
                  {w.context_zh && <div className="muted">{w.context_zh}</div>}
                  <div className="muted small">{w.video_name}{open ? ` · ${fmtTime(w.start)} ▶` : ''}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function FavoritesTab() {
  const [favs, setFavs] = useState<Favorite[] | null>(null);
  useEffect(() => { api.favorites().then(setFavs).catch(() => setFavs([])); }, []);
  const remove = async (f: Favorite) => { await api.removeFavorite(f.id); setFavs((fs) => fs!.filter((x) => x.id !== f.id)); };
  if (!favs) return <p className="muted">加载中…</p>;
  if (!favs.length) return <p className="empty">还没有收藏的句子。看视频时点字幕前面的 ☆ 收藏，点 ✎ 写笔记。</p>;
  return (
    <div className="list">
      {favs.map((f) => {
        const open = playLink(f.video_key, f.start);
        return (
          <div key={f.id} className="item">
            <div className={`ctx ${open ? 'link' : ''}`} onClick={open}>
              <div className="fav-en">{f.en}</div>
              {f.zh && <div className="muted">{f.zh}</div>}
            </div>
            {f.note && <div className="note-text">✎ {f.note}</div>}
            <div className="item-head">
              <span className="muted small">{f.video_name} · 第 {f.cue_i} 句 · {fmtTime(f.start)}</span>
              <span className="spacer" />
              {open && <button className="btn ghost sm" onClick={open}>去练习</button>}
              <button className="icon small-btn" onClick={() => remove(f)} title="取消收藏">✕</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AccountTab() {
  const { me, refresh } = useMe();
  const [name, setName] = useState(me.name);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const update = async (m: Parameters<typeof api.updateMember>[1], ok: string) => {
    try { await api.updateMember(me.id, m); setMsg(ok); refresh(); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="account">
      <section className="panel">
        <h3>头像</h3>
        <div className="avatars">
          {AVATARS.map((a) => <button key={a} className={`avatar-pick ${me.avatar === a ? 'on' : ''}`} onClick={() => update({ avatar: a }, '头像已更新')}>{a}</button>)}
        </div>
        <h3>名字</h3>
        <div className="row-form">
          <input value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn" disabled={!name.trim() || name === me.name} onClick={() => update({ name }, '名字已更新')}>保存</button>
        </div>
        <h3>密码</h3>
        <div className="row-form">
          <input type="password" placeholder={me.hasPassword ? '新密码' : '设置密码（现在没有密码）'} value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="btn" disabled={!pw} onClick={() => { void update({ password: pw }, '密码已更新'); setPw(''); }}>保存</button>
          {me.hasPassword && <button className="btn ghost" onClick={() => update({ password: null }, '已取消密码')}>不用密码</button>}
        </div>
        {msg && <p className="ok">{msg}</p>}
        <button className="btn ghost logout" onClick={async () => { await api.logout(); location.hash = '#/'; location.reload(); }}>退出登录 / 切换成员</button>
      </section>
      {me.isAdmin && <MembersAdmin me={me} />}
    </div>
  );
}

function MembersAdmin({ me }: { me: Me }) {
  const [members, setMembers] = useState<Me[]>([]);
  const [libs, setLibs] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const load = () => api.listMembers().then(setMembers).catch((e) => setError(e.message));
  useEffect(() => { void load(); api.allLibraries().then((r) => setLibs(r.libraries)).catch(() => {}); }, []);

  const add = async () => {
    setError('');
    try { await api.addMember({ name, password: pw || undefined }); setName(''); setPw(''); void load(); } catch (e) { setError((e as Error).message); }
  };
  const toggleLib = async (m: Me, lib: string) => {
    const current = m.libraries ?? libs;
    const next = current.includes(lib) ? current.filter((l) => l !== lib) : [...current, lib];
    await api.updateMember(m.id, { libraries: next.length === libs.length ? null : next });
    void load();
  };
  const resetPw = async (m: Me) => {
    await api.updateMember(m.id, { password: null });
    void load();
  };
  const remove = async (m: Me) => {
    await api.deleteMember(m.id);
    void load();
  };

  return (
    <section className="panel">
      <h3>家庭成员（管理员）</h3>
      <div className="members-admin">
        {members.map((m) => (
          <div key={m.id} className="member-row">
            <div className="item-head">
              <span className="avatar sm">{m.avatar}</span><b>{m.name}</b>
              {m.isAdmin && <span className="tag">管理员</span>}
              <span className="muted small">{m.hasPassword ? '有密码' : '无密码'}</span>
              <span className="spacer" />
              {m.id !== me.id && m.hasPassword && <button className="btn ghost sm" onClick={() => resetPw(m)}>清除密码</button>}
              {m.id !== me.id && <DeleteButton onConfirm={() => remove(m)} />}
            </div>
            {!m.isAdmin && libs.length > 0 && (
              <div className="lib-access">
                <span className="muted small">可看的视频库：</span>
                {libs.map((l) => (
                  <label key={l}><input type="checkbox" checked={!m.libraries || m.libraries.includes(l)} onChange={() => toggleLib(m, l)} /> {l}</label>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <h3>添加成员</h3>
      <div className="row-form">
        <input placeholder="名字" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="密码（可不填）" type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button className="btn" disabled={!name.trim()} onClick={add}>添加</button>
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** Two-tap delete instead of a browser confirm() dialog. */
function DeleteButton({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return <button className={`btn ${armed ? 'danger' : 'ghost'} sm`} onClick={() => (armed ? onConfirm() : setArmed(true))}>{armed ? '确认删除' : '删除'}</button>;
}

/** Admin: pick which NAS folders are video libraries. */
function LibrariesTab() {
  const [libs, setLibs] = useState<AdminLibrary[] | null>(null);
  const [roots, setRoots] = useState<string[]>([]);
  const [listing, setListing] = useState<FsListing | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const loadLibs = () => api.adminLibraries().then(setLibs).catch((e) => setError(e.message));
  const browse = (p: string) => {
    setError('');
    api.adminFs(p).then((l) => { setListing(l); setName(l.path.split('/').pop() ?? ''); }).catch((e) => setError(e.message));
  };
  useEffect(() => {
    void loadLibs();
    api.adminRoots().then((r) => { setRoots(r.roots); if (r.roots[0]) browse(r.roots[0]); }).catch((e) => setError(e.message));
  }, []);

  const add = async () => {
    if (!listing) return;
    setError(''); setMsg('');
    try {
      await api.addLibrary(name, listing.path);
      setMsg(`已添加"${name}"，正在扫描视频，稍后刷新首页就能看到`);
      void loadLibs();
      setTimeout(() => void loadLibs(), 4000);
    } catch (e) { setError((e as Error).message); }
  };
  const remove = async (l: AdminLibrary) => {
    try { await api.removeLibrary(l.name); void loadLibs(); } catch (e) { setError((e as Error).message); }
  };

  const used = new Set((libs ?? []).map((l) => l.root));
  const crumbs = listing ? listing.path.split('/').filter(Boolean) : [];

  return (
    <div className="account">
      <section className="panel">
        <h3>当前的视频库</h3>
        {libs && !libs.length && <p className="muted">还没有视频库，在下面选一个 NAS 文件夹添加。</p>}
        {libs?.map((l) => (
          <div key={l.name} className="member-row">
            <div className="item-head">
              <b>{l.name}</b>
              <span className="muted small">{l.count} 个视频</span>
              <span className="spacer" />
              {l.source === 'ui' ? <DeleteButton onConfirm={() => remove(l)} /> : <span className="muted small">在 docker-compose 中挂载</span>}
            </div>
            <div className="muted small path">{l.root}</div>
          </div>
        ))}
        <p className="muted small">移除视频库不会删除 NAS 上的任何文件，只是网站里不再显示；这个库里的学习进度和收藏会保留在账号里。</p>
      </section>

      <section className="panel">
        <h3>添加视频库：选择 NAS 上的文件夹</h3>
        {!roots.length && !error && <p className="muted">加载中…</p>}
        {roots.length === 0 && error && (
          <p className="muted small">没有找到 NAS 挂载。请在 docker-compose 的 volumes 里加一行，例如 <code>- /vol1:/nas/vol1:ro</code>，然后重建容器。</p>
        )}
        {roots.length > 1 && (
          <div className="seg">{roots.map((r) => <button key={r} className={listing?.path.startsWith(r) ? 'on' : ''} onClick={() => browse(r)}>{r}</button>)}</div>
        )}
        {listing && (
          <>
            <nav className="crumbs fs">
              {crumbs.map((c, i) => {
                const p = '/' + crumbs.slice(0, i + 1).join('/');
                const inside = roots.some((r) => p === r || p.startsWith(r + '/'));
                return <span key={i}><span>/</span>{inside ? <a onClick={() => browse(p)}>{c}</a> : <span>{c}</span>}</span>;
              })}
            </nav>
            <div className="fs-list">
              {listing.parent && <div className="fs-item" onClick={() => browse(listing.parent!)}>⬆ 上一级</div>}
              {listing.dirs.map((d) => {
                const full = `${listing.path}/${d}`;
                return (
                  <div key={d} className="fs-item" onClick={() => browse(full)}>
                    ▤ {d}{used.has(full) && <span className="tag">已是视频库</span>}
                  </div>
                );
              })}
              {!listing.dirs.length && <div className="muted small pad">没有子文件夹</div>}
            </div>
            <p className="muted small">当前文件夹：{listing.path}{listing.videos ? ` · 里面直接有 ${listing.videos} 个视频` : ''}（子文件夹里的视频也会被扫描）</p>
            <div className="row-form">
              <input placeholder="视频库名字，例如：美剧" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn" disabled={!name.trim() || used.has(listing.path)} onClick={add}>把这个文件夹添加为视频库</button>
            </div>
          </>
        )}
        {msg && <p className="ok">{msg}</p>}
        {error && <p className="error">{error}</p>}
      </section>
    </div>
  );
}
