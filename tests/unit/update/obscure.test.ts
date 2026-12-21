// The server address the build writes into the game is scrambled, not plain (src/core/obscure.ts).
import { describe, expect, it } from 'vitest';
import { hideText, revealText } from '../../../src/core/obscure';

describe('hideText and revealText', () => {
  it('gives back the address it scrambled', () => {
    const address = 'https://cdn.example.com/some-path';
    expect(revealText(hideText(address))).toBe(address);
  });

  it('leaves no plain address in the scrambled text', () => {
    const hidden = hideText('https://pub-0123456789abcdef.r2.dev');
    expect(hidden).not.toMatch(/http|r2\.dev|pub-/);
    expect(atob(hidden)).not.toMatch(/http|r2\.dev|pub-/);
  });

  it('keeps an empty text empty (no server: updates off)', () => {
    expect(hideText('')).toBe('');
    expect(revealText('')).toBe('');
  });

  it('reads anything that is not a scrambled text as no address', () => {
    expect(revealText('%%% not base64')).toBe('');
    expect(revealText(btoa(String.fromCharCode(0xff, 0xfe, 0xfd)))).toBe('');
  });
});
