// Vitest: which server copies of the bundled scripts the refresh may replace (src/core/scriptRefresh.ts):
// only a copy that is byte for byte an earlier repository version; one anybody edited is kept.
import { describe, expect, it } from 'vitest';
import { planRefresh } from '../../../src/core/scriptRefresh';

const OLD = '# 시험 「발령」\n\n- 스크립트 ID: `t1`\n\n---\n\n[연출: 그림 지시]\n지문.\n';
const NOW = '# 시험 「발령」\n\n- 스크립트 ID: `t1`\n\n---\n\n[메모: 그림 지시]\n지문.\n';

describe('planRefresh', () => {
  it('leaves a copy the server lacks alone (the seed adds it), leaves one that is the md now, and replaces an untouched earlier version', () => {
    // Act
    const plan = planRefresh([
      { name: 'a.md', current: NOW, server: null, past: [OLD] },
      { name: 'b.md', current: NOW, server: NOW, past: [OLD] },
      { name: 'c.md', current: NOW, server: OLD, past: [OLD, OLD] },
    ]);

    // Assert
    expect(plan).toEqual([{ name: 'a.md', action: 'absent' }, { name: 'b.md', action: 'same' }, { name: 'c.md', action: 'refresh' }]);
  });

  it('keeps a copy that differs from every version by as little as a line ending or a final newline', () => {
    const plan = planRefresh([
      { name: 'd.md', current: NOW, server: OLD.replace(/\n/g, '\r\n'), past: [OLD] },
      { name: 'e.md', current: NOW, server: OLD.trimEnd(), past: [OLD] },
      { name: 'f.md', current: NOW, server: OLD.replace('지문.', '고친 지문.'), past: [OLD] },
    ]);
    expect(plan.map((p) => p.action)).toEqual(['edited', 'edited', 'edited']);
  });
});
