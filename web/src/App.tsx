import { useEffect, useState } from 'react';
import { LibraryPage } from './LibraryPage';
import { PlayerPage } from './PlayerPage';
import { LocalPage } from './LocalPage';

/** Hash routes: #/ , #/lib/<name>/<dir...> , #/play/<id> */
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
  const [head, ...rest] = route.split('/');
  if (head === 'local') return <LocalPage />;
  if (head === 'play' && rest[0]) return <PlayerPage id={rest[0]} />;
  if (head === 'lib' && rest[0]) return <LibraryPage library={rest[0]} dir={rest.slice(1).join('/')} />;
  return <LibraryPage />;
}

export const go = (path: string) => { location.hash = `#/${path.split('/').map(encodeURIComponent).join('/')}`; };
