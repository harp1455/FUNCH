import { useEffect, useRef, useState } from 'preact/hooks';
import { apkUrl, checkForUpdate, UPDATE_URL, type UpdateOffer } from '../update/latest';
import { appUpdater, type Updater } from '../update/updater';
import { Sheet, toast } from './Sheet';

/** Asking again when the app comes back to the front, at most this often. */
const RECHECK_MS = 30 * 60_000;
/** The settings page asks for a check now with this window event. */
export const CHECK_EVENT = 'editor-update-check';

type Step =
  | { t: 'offer' }
  | { t: 'permission' }
  | { t: 'downloading'; pct: number | null }
  | { t: 'installing' }
  | { t: 'failed'; why: string };

/**
 * The editor app's own update (spec 2026-12-20-script-editor-design §8): in the Android app it reads
 * the release's latest.json at launch and when the app comes back to the front, and offers a newer
 * build in a sheet: download (checked against its SHA-256), then Android's installer. Installing
 * over the app keeps every script. On the web it does nothing.
 */
export function AppUpdate() {
  const updater = useRef<Updater | null>(appUpdater());
  const [offer, setOffer] = useState<UpdateOffer | null>(null);
  const [step, setStep] = useState<Step>({ t: 'offer' });
  const last = useRef(0);
  const later = useRef(false);
  // Counts the update attempts: closing the sheet ends the one under way, so a download that
  // finishes after 나중에 never opens the installer.
  const attempt = useRef(0);

  const check = async (asked: boolean) => {
    const u = updater.current;
    if (!u) return;
    last.current = Date.now();
    const o = await checkForUpdate({ url: UPDATE_URL, installedBuild: () => u.installedBuild(), fetchText: url => u.fetchText(url), warn: (...a) => console.warn(...a) });
    if (o) { later.current = false; setStep({ t: 'offer' }); setOffer(o); }
    else if (asked) toast('지금 앱이 최신입니다');
  };

  useEffect(() => {
    if (!updater.current) return;
    void check(false);
    const back = () => {
      if (document.visibilityState === 'visible' && !later.current && Date.now() - last.current > RECHECK_MS) void check(false);
    };
    const asked = () => void check(true);
    document.addEventListener('visibilitychange', back);
    addEventListener(CHECK_EVENT, asked);
    return () => { document.removeEventListener('visibilitychange', back); removeEventListener(CHECK_EVENT, asked); };
  }, []);

  if (!offer || !updater.current) return null;
  const u = updater.current;
  const close = () => { later.current = true; attempt.current += 1; setOffer(null); };

  const start = async () => {
    const mine = attempt.current += 1;
    const on = () => attempt.current === mine;
    const show = (s: Step) => { if (on()) setStep(s); };
    try {
      const allowed = await u.canInstall();
      if (!on()) return;
      if (!allowed) { show({ t: 'permission' }); return; }
      show({ t: 'downloading', pct: null });
      await u.download(apkUrl(UPDATE_URL, offer.latest.apk), offer.latest.sha256, (done, total) => show({ t: 'downloading', pct: total > 0 ? Math.floor((done * 100) / total) : null }));
      if (!on()) return;
      show({ t: 'installing' });
      await u.install();
    } catch (e) {
      show({ t: 'failed', why: String((e as Error)?.message ?? e) });
    }
  };

  const mb = (offer.latest.size / 1024 / 1024).toFixed(1);
  return (
    <Sheet title="새 버전이 있습니다" sub={`빌드 ${offer.latest.build} (지금 ${offer.installed}). ${mb} MB를 받아 설치합니다. 설치해도 이 기기의 대본은 그대로 남습니다.`} onClose={close}>
      {step.t === 'permission' && (
        <p class="help" role="status">이 앱이 설치 화면을 열 수 있게 허용해야 합니다. 설정에서 "출처를 알 수 없는 앱 설치"를 켠 뒤 돌아와 다시 누르세요.</p>
      )}
      {step.t === 'downloading' && <p class="help" role="status">받는 중… {step.pct === null ? '' : `${step.pct}%`}</p>}
      {step.t === 'installing' && <p class="help" role="status">설치 화면이 열렸습니다. 설치를 누르면 새 버전으로 바뀝니다.</p>}
      {step.t === 'failed' && <p class="help bad" role="alert">업데이트하지 못했습니다 ({step.why}). 다시 누르세요.</p>}
      <div class="acts">
        <button class="btn quiet" onClick={close}>나중에</button>
        {step.t === 'permission' && <button class="btn secondary" onClick={() => void u.openInstallSettings().catch(() => toast('설정 화면을 열지 못했습니다. 폰 설정 > 앱에서 허용해 주세요'))}>설정 열기</button>}
        <button class="btn primary" disabled={step.t === 'downloading'} onClick={() => void start()}>
          {step.t === 'offer' ? '업데이트' : step.t === 'installing' ? '설치 화면 다시 열기' : '다시 시도'}
        </button>
      </div>
    </Sheet>
  );
}

/** The installed build and a button that checks now; only in the Android app. */
export function AppVersion() {
  const [build, setBuild] = useState<number | null>(null);
  useEffect(() => { void appUpdater()?.installedBuild().then(setBuild).catch(() => {}); }, []);
  if (build === null) return null;
  return (
    <section aria-label="앱 업데이트">
      <h2>앱</h2>
      <p class="help">빌드 {build}. 새 버전은 앱을 열 때 확인합니다.</p>
      <button class="btn secondary" onClick={() => dispatchEvent(new Event(CHECK_EVENT))}>업데이트 확인</button>
    </section>
  );
}
