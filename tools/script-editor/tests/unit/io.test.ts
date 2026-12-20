import { describe, expect, it } from 'vitest';
import { backupName, fileNames } from '../../src/io/names';
import { parse } from '../../src/core/parse';

describe('file names', () => {
  it('uses the first script id when there is one', () => {
    const doc = parse('# 제목\n- 스크립트 ID: `ch1_intro`\n\n---\n\n지문\n');
    expect(fileNames(doc, '아무 이름')).toEqual({ md: 'ch1_intro.md', json: 'ch1_intro.scripts.json' });
  });

  it('falls back to the doc name with unsafe characters replaced', () => {
    const doc = parse('지문\n');
    expect(fileNames(doc, '장면 1: "발령"?')).toEqual({ md: '장면 1_ _발령__.md', json: '장면 1_ _발령__.scripts.json' });
    expect(fileNames(doc, '   ').md).toBe('대본.md');
  });

  it('names backups by local date', () => {
    expect(backupName(new Date(2026, 11, 20, 23, 59))).toBe('funch-scripts-backup-20261220.json');
    expect(backupName(new Date(2027, 0, 3))).toBe('funch-scripts-backup-20270103.json');
  });
});
