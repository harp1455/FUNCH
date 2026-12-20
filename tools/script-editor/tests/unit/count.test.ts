import { describe, expect, it } from 'vitest';
import { fromChip, level, LIMITS, particleAfterUser, toChip, u16 } from '../../src/core/count';

describe('count', () => {
  it('counts UTF-16 units with {{user}} as 8', () => {
    expect(u16('담당관 {{user}}입니다')).toBe(15);
    expect(u16('abc')).toBe(3);
    expect(u16('🅄')).toBe(2);
  });

  it('grades lengths against the game limits', () => {
    expect(level(80, LIMITS.text)).toBe('ok');
    expect(level(81, LIMITS.text)).toBe('warn');
    expect(level(120, LIMITS.text)).toBe('warn');
    expect(level(121, LIMITS.text)).toBe('over');
    expect(level(9, LIMITS.speaker)).toBe('over');
    expect(level(21, LIMITS.choice)).toBe('warn');
  });

  it('flags a particle glued to {{user}}', () => {
    expect(particleAfterUser('{{user}}는 웃었다')).toBe(true);
    expect(particleAfterUser('{{user}}에게 건넨다')).toBe(true);
    expect(particleAfterUser('담당관 {{user}}입니다!')).toBe(false);
    expect(particleAfterUser('왔구나, {{user}}.')).toBe(false);
  });

  it('turns {{user}} into the chip and back', () => {
    const s = '오, {{user}}. {{user}}입니다';
    expect(toChip(s)).toBe('오, 🅄. 🅄입니다');
    expect(fromChip(toChip(s))).toBe(s);
  });
});
