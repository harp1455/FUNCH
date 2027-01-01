import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_SETTINGS, type Settings } from '../core/settings';
import { loadConn, type ServerConn } from '../server/client';
import { openStore, type Store } from '../store/store';
import { AppUpdate } from './AppUpdate';
import { Editor } from './Editor';
import { Notices } from './Notices';
import { Library } from './Library';
import { Preview } from './Preview';
import { SettingsPage } from './Settings';
import { ToastHost } from './Sheet';

/** The parsed hash route: #/, #/doc/<id>, #/doc/<id>/play[/<itemId>], #/settings. */
export type Route = { name: 'notices' } | { name: 'library' } | { name: 'doc'; id: string } | { name: 'play'; id: string; from?: string; script: number } | { name: 'settings' };

export function readRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'doc' && parts[1]) {
    if (parts[2] === 'play') return { name: 'play', id: parts[1], script: Number(parts[3] ?? 0) || 0, from: parts[4] };
    return { name: 'doc', id: parts[1] };
  }
  if (parts[0] === 'notices') return { name: 'notices' };
  if (parts[0] === 'settings') return { name: 'settings' };
  return { name: 'library' };
}

/** Navigates by setting the hash (so the Android back button walks the same history). */
export function go(hash: string): void {
  location.hash = hash;
}

export function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [conn, setConn] = useState<ServerConn | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, setRoute] = useState<Route>(() => readRoute(location.hash));

  useEffect(() => {
    const on = () => setRoute(readRoute(location.hash));
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    openStore()
      .then(async s => { setSettings(await s.settings()); setConn(await loadConn(s)); setStore(s); })
      .catch(e => setError(`기기 저장소를 열 수 없습니다 (${String(e?.message ?? e)}). 시크릿 모드라면 일반 창에서 여세요.`));
  }, []);

  const saveSettings = async (s: Settings) => {
    setSettings(s);
    await store?.putSettings(s);
  };

  if (error) return <div class="page"><p class="empty">{error}</p></div>;
  if (!store) return <div class="page" />;
  return (
    <>
      {route.name === 'notices' && <Notices conn={conn} />}
      {route.name === 'library' && <Library store={store} conn={conn} settings={settings} onRestored={async () => setSettings(await store.settings())} />}
      {route.name === 'doc' && <Editor key={route.id} store={store} id={route.id} settings={settings} conn={conn} />}
      {route.name === 'play' && <Preview store={store} id={route.id} script={route.script} from={route.from} settings={settings} />}
      {route.name === 'settings' && <SettingsPage store={store} settings={settings} onSave={saveSettings} conn={conn} onConn={setConn} />}
      <AppUpdate />
      <ToastHost />
    </>
  );
}
