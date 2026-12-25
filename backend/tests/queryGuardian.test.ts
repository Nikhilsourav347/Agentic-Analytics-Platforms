import { describe, expect, it } from 'vitest';
import { QueryGuardian } from '../src/security/queryGuardian.js';

describe('QueryGuardian', () => {
  it('approves a read-only aggregation', () => {
    const res = QueryGuardian.validate('sales', [
      { $match: { region: 'South' } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, total: { $sum: '$revenue' } } },
      { $sort: { total: -1 } },
      { $limit: 10 },
    ]);
    expect(res.valid).toBe(true);
    expect(res.risk).toBe('LOW');
  });

  it.each([
    ['$out', [{ $match: {} }, { $out: 'stolen' }]],
    ['$merge', [{ $merge: { into: 'x' } }]],
    ['$function', [{ $project: { x: { $function: { body: 'f', args: [], lang: 'js' } } } }]],
    ['$lookup', [{ $lookup: { from: 'users', localField: 'a', foreignField: 'b', as: 'u' } }]],
  ])('blocks %s', (keyword, pipeline) => {
    const res = QueryGuardian.validate('sales', pipeline as any[]);
    expect(res.valid).toBe(false);
    expect(res.violations.join(' ').toLowerCase()).toContain(keyword.toLowerCase());
  });

  it('blocks unknown collections and unknown fields', () => {
    expect(QueryGuardian.validate('users', [{ $match: {} }]).valid).toBe(false);
    const res = QueryGuardian.validate('sales', [{ $group: { _id: '$password', n: { $sum: 1 } } }]);
    expect(res.valid).toBe(false);
    expect(res.violations.join(' ')).toMatch(/Unknown field/);
  });

  it('rejects empty and oversized pipelines', () => {
    expect(QueryGuardian.validate('sales', []).valid).toBe(false);
    const big = Array.from({ length: 11 }, () => ({ $limit: 5 }));
    expect(QueryGuardian.validate('sales', big).valid).toBe(false);
  });

  it('accepts the read-only date operators and $date literals models tend to write', () => {
    const res = QueryGuardian.validate('sales', [
      { $match: { date: { $gte: { $date: '2026-08-01T00:00:00Z' }, $lt: '2026-09-01T00:00:00.000Z' } } },
      { $match: { $expr: { $gte: ['$date', { $dateSubtract: { startDate: '$$NOW', unit: 'month', amount: 1 } }] } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date' } }, revenue: { $sum: '$revenue' } } },
    ]);
    expect(res.violations).toEqual([]);
    expect(res.valid).toBe(true);
  });

  it('still blocks JavaScript and writes hidden inside date expressions', () => {
    const res = QueryGuardian.validate('sales', [{ $match: { $expr: { $function: { body: 'x', args: [], lang: 'js' } } } }]);
    expect(res.valid).toBe(false);
  });

  it('validates fields in nested predicates and rejects impossible dates or stage shapes', () => {
    expect(QueryGuardian.validate('sales', [{ $match: { $or: [{ missingField: 1 }] } }]).valid).toBe(false);
    expect(QueryGuardian.validate('sales', [{ $match: { date: '2026-02-31' } }]).valid).toBe(false);
    expect(QueryGuardian.validate('sales', [{ $project: { missingField: 1 } }]).valid).toBe(false);
    expect(QueryGuardian.validate('sales', [{ $match: {}, $limit: 1 }]).valid).toBe(false);
  });

  it('gives actionable hints for unrecognized operators', () => {
    const res = QueryGuardian.validate('sales', [{ $match: { date: { $bogus: 1 } } }]);
    expect(res.violations.join(' ')).toMatch(/Unrecognized operator: "\$bogus"\. Use only/);
  });
});
