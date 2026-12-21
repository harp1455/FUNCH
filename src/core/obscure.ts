// Scrambles a text that the build writes into the game, so it does not stand in the built files
// as plain text: the distribution server's address (vite.config.ts writes it, BootScene reads it).
// This only keeps the address out of a casual search of the APK or the page for "http"; it is not
// encryption, because the key ships with the game. No imports: vite.config.ts uses it too.

/** The scramble key. Public on purpose: see the note above. */
const KEY = 'funch-content';

/** XOR of `bytes` with KEY repeated. */
function mix(bytes: Uint8Array): Uint8Array {
  const key = new TextEncoder().encode(KEY);
  return bytes.map((b, i) => b ^ key[i % key.length]);
}

/**
 * `plain` scrambled to base64 ('' stays '').
 * @example hideText('https://cdn.example.com') // a base64 text with no "http" in it
 */
export function hideText(plain: string): string {
  if (plain === '') return '';
  return btoa(String.fromCharCode(...mix(new TextEncoder().encode(plain))));
}

/**
 * The text `hideText` scrambled; '' for '' or for anything that is not such a text.
 * @example revealText(hideText('https://cdn.example.com')) // 'https://cdn.example.com'
 */
export function revealText(hidden: string): string {
  if (hidden === '') return '';
  try {
    const bin = atob(hidden);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(mix(bytes));
  } catch {
    return '';
  }
}
