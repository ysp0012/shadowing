import { useEffect, useState } from 'react';
import { api, type Member } from './api';

export function LoginPage({ onDone }: { onDone: () => void }) {
  const [data, setData] = useState<{ setup: boolean; members: Member[] } | null>(null);
  const [picked, setPicked] = useState<Member | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.members().then(setData).catch((e) => setError(e.message)); }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); onDone(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const login = (m: Member, pw = '') => run(() => api.login(m.id, pw));

  if (!data) return <div className="login"><p className="muted">{error || '加载中…'}</p></div>;

  if (data.setup) {
    return (
      <div className="login">
        <h1>影子跟读</h1>
        <p className="muted">第一次使用，先创建管理员账号。之后可以在"我的"里给家人添加账号。</p>
        <form className="login-form" onSubmit={(e) => { e.preventDefault(); void run(() => api.setup(name, password)); }}>
          <input placeholder="你的名字" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <input placeholder="密码（可不填）" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn" disabled={busy || !name.trim()}>创建并进入</button>
        </form>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="login">
      <h1>影子跟读</h1>
      <p className="muted">谁在学习？</p>
      <div className="members">
        {data.members.map((m) => (
          <button key={m.id} className={`member ${picked?.id === m.id ? 'on' : ''}`}
            onClick={() => { setPicked(m); setPassword(''); setError(''); if (!m.hasPassword) void login(m); }}>
            <span className="avatar">{m.avatar || m.name.slice(0, 1)}</span>
            <span>{m.name}</span>
          </button>
        ))}
      </div>
      {picked?.hasPassword && (
        <form className="login-form" onSubmit={(e) => { e.preventDefault(); void login(picked, password); }}>
          <input placeholder={`${picked.name} 的密码`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          <button className="btn" disabled={busy}>进入</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
