// Getting files in and out (spec §7). In a browser: file input, download, Web Share when the
// browser offers it, clipboard. In the Android app (Capacitor): the same file input (the WebView
// opens the system picker), and the system share sheet for everything that leaves the app.
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** True inside the Android app. */
export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** Opens the file picker and reads the chosen file as text; null when nothing was chosen. */
export function pickTextFile(): Promise<{ name: string; text: string } | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.style.display = 'none';
    let settled = false;
    const finish = (v: { name: string; text: string } | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(v);
    };
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      finish(f ? { name: f.name, text: await f.text() } : null);
    });
    input.addEventListener('cancel', () => finish(null));
    document.body.append(input);
    input.click();
  });
}

/** Saves a file through the browser's download. Not available in the app (use shareFile). */
export function downloadFile(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** True when shareFile can open a share sheet here. */
export function canShareFiles(): boolean {
  if (isNative()) return true;
  try {
    const probe = new File(['x'], 'x.txt', { type: 'text/plain' });
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

/** Opens the share sheet with the text as a file (Claude app, Drive, "save to Files", …). */
export async function shareFile(name: string, text: string, mime: string): Promise<'shared' | 'cancelled' | 'unsupported'> {
  try {
    if (isNative()) {
      const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
      await Share.share({ title: name, files: [uri], dialogTitle: name });
      return 'shared';
    }
    if (!canShareFiles()) return 'unsupported';
    await navigator.share({ files: [new File([text], name, { type: mime })], title: name });
    return 'shared';
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/cancel|abort/i.test(msg) || (e as Error)?.name === 'AbortError') return 'cancelled';
    throw e;
  }
}

/** Copies text to the clipboard. False when the platform refused. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
