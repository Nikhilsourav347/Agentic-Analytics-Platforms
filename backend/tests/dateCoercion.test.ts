import { describe, expect, it } from 'vitest';
import { coerceDates, isIsoDateString } from '../src/security/dateCoercion.js';

const dateFields = new Set(['date']);

describe('coerceDates', () => {
  it('converts ISO strings compared against date fields in $match', () => {
    const [stage] = coerceDates([{ $match: { date: { $gte: '2026-08-01T00:00:00.000Z', $lt: '2026-09-01' } } }], dateFields);
    expect(stage.$match.date.$gte).toEqual(new Date('2026-08-01T00:00:00.000Z'));
    expect(stage.$match.date.$lt).toEqual(new Date('2026-09-01T00:00:00.000Z')); // date-only is UTC midnight
  });

  it('handles $and/$or and $in', () => {
    const [stage] = coerceDates(
      [{ $match: { $and: [{ date: { $gte: '2026-01-01' } }, { $or: [{ date: { $in: ['2026-02-01', '2026-03-01'] } }] }] } }],
      dateFields
    );
    expect(stage.$match.$and[0].date.$gte).toBeInstanceOf(Date);
    expect(stage.$match.$and[1].$or[0].date.$in[1]).toBeInstanceOf(Date);
  });

  it('converts strings compared with a date field inside $expr', () => {
    const [stage] = coerceDates([{ $match: { $expr: { $and: [{ $gte: ['$date', '2026-09-01'] }, { $lt: ['$date', '2026-10-01'] }] } } }], dateFields);
    expect(stage.$match.$expr.$and[0].$gte[1]).toBeInstanceOf(Date);
  });

  it('turns { $date: "..." } literals into Dates anywhere', () => {
    const [stage] = coerceDates([{ $match: { date: { $gte: { $date: '2026-09-01T00:00:00Z' } } } }], dateFields);
    expect(stage.$match.date.$gte).toEqual(new Date('2026-09-01T00:00:00Z'));
  });

  it('does not touch strings on non-date fields or group labels', () => {
    const pipeline = [{ $match: { region: '2026-09-01', product: 'Product A' } }, { $group: { _id: '$region', label: { $first: '2026-09-01' } } }];
    expect(coerceDates(pipeline, dateFields)).toEqual(pipeline);
  });

  it('does not mutate the input pipeline', () => {
    const input = [{ $match: { date: { $gte: '2026-09-01' } } }];
    coerceDates(input, dateFields);
    expect(input[0].$match.date.$gte).toBe('2026-09-01');
  });
});

describe('isIsoDateString', () => {
  it('accepts dates and rejects other strings', () => {
    expect(isIsoDateString('2026-09-01')).toBe(true);
    expect(isIsoDateString('2026-09-01T10:00:00.000Z')).toBe(true);
    expect(isIsoDateString('Product A')).toBe(false);
    expect(isIsoDateString('2026-13-45')).toBe(false);
  });
});
