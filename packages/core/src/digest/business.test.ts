// Сводка для Бизнеса: явный список полей, без хостов, статусов, кодов и подробностей ошибки; неотличимые строки складываются.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DigestRow, DigestState } from './api.ts';
import { businessDigest } from './business.ts';

const row = (p: Partial<DigestRow> & Pick<DigestRow, 'key'>): DigestRow => ({
  system: null,
  method: null,
  host: null,
  total: 0,
  counts: {},
  failures: 0,
  trend: [{}, {}],
  errors: [],
  examples: [],
  ...p,
});

const STATE: DigestState = {
  id: 'd1',
  status: 'done',
  period: { preset: '24h', fromMs: 0, toMs: 2, bucketMs: 1, retentionDays: null },
  startedAt: 0,
  finishedAt: 5,
  progress: { windowsDone: 2, windowsTotal: 2 },
  coverage: { linesRead: 10, share: 1, buckets: [1, 1], windowsRead: 2, windowsTotal: 2, windowsSkipped: 0, stoppedBy: null, filtered: true, limits: { maxLines: 200_000, maxSeconds: 120 } },
  catalog: true,
  totals: { total: 9, counts: { success: 5, error: 4 }, failures: 4, systems: 3, rows: 4 },
  rows: [
    row({
      key: 'm:7',
      system: { key: 'ledger', name: 'Платёжное ядро' },
      method: { id: 7, name: 'Списание' },
      host: 'ledger.test.example:8080',
      total: 3,
      counts: { success: 1, error: 2 },
      failures: 2,
      trend: [{ success: 1 }, { error: 2 }],
      errors: [
        { kind: 'rule', title: 'Недостаточно средств', http: null, code: null, count: 1 },
        { kind: 'http', title: null, http: 500, code: null, count: 1 },
      ],
      examples: [{ correlationId: 'c1', fromMs: 1, toMs: 2, outcome: 'error' }],
    }),
    row({ key: 'h:|a.test.example', host: 'a.test.example', total: 2, counts: { error: 1, success: 1 }, failures: 1, trend: [{ error: 1 }, { success: 1 }], errors: [{ kind: 'code', title: null, http: null, code: 'E77', count: 1 }], examples: [{ correlationId: 'c2', fromMs: 1, toMs: 1, outcome: 'error' }] }),
    row({ key: 'h:|b.test.example', host: 'b.test.example', total: 2, counts: { error: 1, success: 1 }, failures: 1, trend: [{ success: 1 }, { error: 1 }], errors: [{ kind: 'no-response', title: null, http: null, code: null, count: 1 }], examples: [{ correlationId: 'c3', fromMs: 1, toMs: 3, outcome: 'error' }] }),
    row({ key: 'h:ledger|ledger-2.test.example', system: { key: 'ledger', name: 'Платёжное ядро' }, host: 'ledger-2.test.example', total: 2, counts: { success: 2 }, trend: [{ success: 2 }, {}] }),
  ],
  error: { code: 'timeout', details: 'хранилище не ответило за 30 с: ledger.test.example', retryAfterSeconds: 5 },
};

describe('сводка для Бизнеса', () => {
  const biz = businessDigest(STATE);
  const text = JSON.stringify(biz);

  it('нет хостов, HTTP-статусов, кодов из ответов и подробностей ошибки хранилища', () => {
    expect(text).not.toMatch(/test\.example|E77|"http":500|не ответило/);
    expect(biz.rows.every((r) => r.host === null)).toBe(true);
    expect(biz.error).toEqual({ code: 'timeout', retryAfterSeconds: 5 });
  });

  it('названия справочника и числа остаются; методы не из справочника на разных хостах — одна строка', () => {
    // Порядок прежний: по сбоям, затем по обменам.
    expect(biz.rows.map((r) => [r.key, r.total, r.failures])).toEqual([
      ['unknown', 4, 2],
      ['m:7', 3, 2],
      ['s:ledger', 2, 0],
    ]);
    const unknown = biz.rows[0]!;
    expect(unknown.trend).toEqual([{ error: 1, success: 1 }, { success: 1, error: 1 }]);
    expect(unknown.errors).toEqual([
      { kind: 'other', title: null, http: null, code: null, count: 1 },
      { kind: 'no-response', title: null, http: null, code: null, count: 1 },
    ].sort((a, b) => b.count - a.count));
    expect(unknown.examples.map((x) => x.correlationId)).toEqual(['c3', 'c2']);
    expect(biz.rows[1]!.errors).toEqual([
      { kind: 'rule', title: 'Недостаточно средств', http: null, code: null, count: 1 },
      { kind: 'other', title: null, http: null, code: null, count: 1 },
    ]);
    expect(biz.totals.rows).toBe(3);
  });

  it('файл собирает ответ из явных полей: копирования объекта целиком нет', () => {
    const source = readFileSync(new URL('./business.ts', import.meta.url), 'utf8');
    const copies = source.split('\n').filter((l) => /\{\s*\.\.\.(?!\()[a-z]/.test(l.replace(/\/\/.*$/, '')));
    expect(copies).toEqual([]);
  });
});
