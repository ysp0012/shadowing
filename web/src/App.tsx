import { useCallback, useEffect, useState } from 'react';
import { api, authEvents, type Me } from './api';
import { MeContext } from './auth';
import { LibraryPage } from './LibraryPage';
import { PlayerPage } from './PlayerPage';
import { LocalPage } from './LocalPage';
import { LoginPage } from './LoginPage';
import { MePage } from './MePage';

/** Hash routes: #/ , #/lib/<name>/<dir...> , #/play/<id>[/<seconds>] , #/local , #/me[/<tab>] */
function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return decodeURIComponent(hash.replace(/^#\/?/, ''));
}

export function App() {
  const route = useHash();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const refresh = useCallback(() => { api.me().then(setMe).catch(() => setMe(null)); }, []);

  useEffect(() => {
    refresh();
    const out = () => setMe(null);
    authEvents.addEventListener('logout', out);
    return () => authEvents.removeEventListener('logout', out);
  }, [refresh]);

  if (me === undefined) return null;
  if (me === null) return <LoginPage onDone={refresh} />;

  const [head, ...rest] = route.split('/');
  let page;
  if (head === 'local') page = <LocalPage />;
  else if (head === 'me') page = <MePage tab={rest[0]} />;
  else if (head === 'play' && rest[0]) page = <PlayerPage id={rest[0]} startAt={rest[1] ? Number(rest[1]) : undefined} />;
  else if (head === 'lib' && rest[0]) page = <LibraryPage library={rest[0]} dir={rest.slice(1).join('/')} />;
  else page = <LibraryPage />;
  return <MeContext.Provider value={{ me, refresh }}>{page}</MeContext.Provider>;
}

export const go = (path: string) => { location.hash = `#/${path.split('/').map(encodeURIComponent).join('/')}`; };
