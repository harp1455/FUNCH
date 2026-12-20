import { describe, expect, it } from 'vitest';
import { pathProblem } from './support/paths';

describe('pathProblem (review T-01)', () => {
  it('finds a loop that never ends', () => {
    expect(pathProblem([{ text: '선택', choice: [{ text: '반복', goto: 0 }] }])).toMatch(/loops back to line 0/);
    expect(pathProblem([{ text: '가' }, { text: '나', goto: 0 }])).toMatch(/loops back/);
  });

  it('accepts two branches that share the line after them', () => {
    expect(pathProblem([
      { text: '고를래?', choice: [{ text: '가', goto: 1 }, { text: '나', goto: 2 }] },
      { text: '가 갈래', goto: 3 },
      { text: '나 갈래' },
      { text: '합류', end: true },
    ])).toBeNull();
  });

  it('finds a path that runs off the end and a goto out of range', () => {
    expect(pathProblem([{ text: '가' }])).toMatch(/falls off the end/);
    expect(pathProblem([{ text: '가', choice: [{ text: 'x', goto: 5 }] }])).toMatch(/out of range/);
  });
});
