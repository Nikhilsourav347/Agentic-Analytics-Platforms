import { describe, expect, it } from 'vitest';
import { buildTimeContext, formatTimeContext } from '../src/services/query/timeContext.js';

const range = (ctx: ReturnType<typeof buildTimeContext>, label: string) => ctx.ranges.find((r) => r.label.startsWith(label))!;

describe('buildTimeContext (latest-data anchor)', () => {
  const ctx = buildTimeContext({
    anchor: 'latest-data',
    dataStart: new Date('2025-10-05T00:00:00Z'),
    dataEnd: new Date('2026-09-20T00:00:00Z'),
    now: new Date('2026-11-29T00:00:00Z'), // the wall clock is ignored in this mode
  });

  it('treats the newest month with data as "last month"', () => {
    expect(ctx.lastMonth).toBe('2026-09');
    expect(range(ctx, 'last month')).toMatchObject({ start: '2026-09-01T00:00:00.000Z', end: '2026-10-01T00:00:00.000Z' });
  });

  it('builds the previous month and trailing ranges ending with last month', () => {
    expect(range(ctx, 'previous month')).toMatchObject({ start: '2026-08-01T00:00:00.000Z', end: '2026-09-01T00:00:00.000Z' });
    expect(range(ctx, 'last 3 months')).toMatchObject({ start: '2026-07-01T00:00:00.000Z', end: '2026-10-01T00:00:00.000Z' });
    expect(range(ctx, 'last 12 months')).toMatchObject({ start: '2025-10-01T00:00:00.000Z', end: '2026-10-01T00:00:00.000Z' });
  });

  it('crosses year boundaries correctly', () => {
    const jan = buildTimeContext({ anchor: 'latest-data', dataEnd: new Date('2026-01-10T00:00:00Z') });
    expect(range(jan, 'previous month').start).toBe('2025-12-01T00:00:00.000Z');
    expect(range(jan, 'last 3 months').start).toBe('2025-11-01T00:00:00.000Z');
  });
});

describe('buildTimeContext (wall-clock anchor)', () => {
  it('uses the calendar month before today', () => {
    const ctx = buildTimeContext({ anchor: 'wall-clock', dataEnd: new Date('2026-09-20T00:00:00Z'), now: new Date('2026-11-29T10:00:00Z') });
    expect(ctx.lastMonth).toBe('2026-10');
    expect(range(ctx, 'last month').end).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('formatTimeContext', () => {
  it('lists exact ranges and forbids date arithmetic', () => {
    const text = formatTimeContext(buildTimeContext({ anchor: 'latest-data', dataEnd: new Date('2026-09-20T00:00:00Z') }), 'date');
    expect(text).toContain('last month: date >= "2026-09-01T00:00:00.000Z" and date < "2026-10-01T00:00:00.000Z"');
    expect(text).toMatch(/Do NOT use \$date/);
  });
});
