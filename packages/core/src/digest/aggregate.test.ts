// Счёт сводки: обмены из размеченных записей, итог по правилу итога, «не ошибка», отправка без ответа у края окна, сложение по строкам.
import { describe, expect, it } from 'vitest';
import { annotateRecords } from '../catalog/annotate.ts';
import { exchange, rec, resolverFromFile } from '../catalog/test-catalog.ts';
import type { Resolver } from '../catalog/resolve.ts';
import { buildView, markPending, type ParsedRecord } from '../search/index.ts';
import { DIGEST_FAILURES, MAX_DIGEST_ROWS } from './api.ts';
import { DigestAggregator, exchangeFacts, type ExchangeFact } from './aggregate.ts';

const T0 = Date.UTC(2026, 10, 2, 9, 0, 0);

const FILE = {
  version: 1,
  project: 'pay',
  systems: [
    { key: 'pay', kind: 'project', name: 'Demo Pay' },
    {
      key: 'ledger',
      name: 'Платёжное ядро',
      hosts: ['ledger.test.example:8080'],
      methods: [
        { http: 'POST', path: '/v1/charge', name: 'Списание' },
        { http: 'POST', path: '/v1/status', name: 'Статус списания' },
      ],
      errors: [
        { code: '12', title: 'Недостаточно средств' },
        { text: 'duplicate request', title: 'Повтор запроса', severity: 'ok' },
      ],
      outcomes: [
        { when: { fields: [{ path: 'result', equals: 'error' }] }, outcome: 'error' },
        { when: { fields: [{ path: 'state', equals: 'processing' }] }, outcome: 'pending', text: 'В обработке' },
        { when: { fields: [{ path: 'state', equals: 'skipped' }] }, outcome: 'ignore' },
      ],
    },
  ],
  general: { errors: [{ http: 503, title: 'Система недоступна' }] },
};

const resolver = resolverFromFile(FILE);
const LEDGER = 'http://ledger.test.example:8080';

function annotated(records: ParsedRecord[], r: Resolver | null, readEndMs = T0 + 600_000): ReturnType<typeof annotateRecords> {
  return annotateRecords(markPending(buildView(records, { withOffsets: false }), { readEndMs, incomplete: false }), r);
}

const facts = (records: ParsedRecord[], r: Resolver | null = resolver, opts = { live: false }, readEndMs?: number) => exchangeFacts(annotated(records, r, readEndMs), opts);

describe('обмены запроса', () => {
  it('успех, сбой по правилу итога с заголовком правила ошибки, «не ошибка» по правилу ошибки и по правилу итога', () => {
    const got = facts([
      ...exchange(T0, `${LEDGER}/v1/charge`, { resp: { result: 'ok' } }),
      ...exchange(T0 + 100, `${LEDGER}/v1/charge`, { resp: { result: 'error', error: { code: 12, message: 'Insufficient funds' } } }),
      ...exchange(T0 + 200, `${LEDGER}/v1/charge`, { status: 409, resp: { error: { message: 'duplicate request' } } }),
      ...exchange(T0 + 300, `${LEDGER}/v1/status`, { resp: { state: 'skipped', error: 'nothing to do' } }),
    ]);
    expect(got.map((f) => f.outcome)).toEqual(['success', 'error', 'success', 'success']);
    expect(got[1]).toMatchObject({ system: { key: 'ledger', name: 'Платёжное ядро' }, method: { name: 'Списание' }, host: 'ledger.test.example:8080', atMs: T0 + 100 });
    expect(got[1]!.cause).toEqual({ kind: 'rule', title: 'Недостаточно средств', http: null, code: null });
    expect(got[0]!.rowKey).toBe(got[1]!.rowKey);
    expect(got[3]!.rowKey).not.toBe(got[0]!.rowKey);
  });

  it('итог pending по правилу итога — не сбой; HTTP 503 по общему правилу — сбой с его заголовком', () => {
    const got = facts([...exchange(T0, `${LEDGER}/v1/status`, { resp: { state: 'processing' } }), ...exchange(T0 + 100, `${LEDGER}/v1/status`, { status: 503, resp: 'down' })]);
    expect(got.map((f) => f.outcome)).toEqual(['pending', 'error']);
    expect(got[0]!.cause).toBeNull();
    expect(got[1]!.cause).toEqual({ kind: 'rule', title: 'Система недоступна', http: null, code: null });
  });

  it('сбой без правила: HTTP-статус, иначе код из ответа; методы не из справочника — строкой хоста', () => {
    const got = facts([
      ...exchange(T0, 'https://kyc.test.example/v1/verify', { status: 500, resp: 'oops' }),
      ...exchange(T0 + 100, 'https://kyc.test.example/v1/other', { resp: { error: { code: 'E77', message: 'bad' } } }),
    ]);
    expect(got.map((f) => f.outcome)).toEqual(['error', 'error']);
    expect(got[0]!.cause).toEqual({ kind: 'http', title: null, http: 500, code: null });
    expect(got[1]!.cause).toEqual({ kind: 'code', title: null, http: null, code: 'E77' });
    expect(got[0]).toMatchObject({ system: null, method: null, host: 'kyc.test.example' });
    expect(got[0]!.rowKey).toBe('h:|kyc.test.example');
    expect(got[1]!.rowKey).toBe(got[0]!.rowKey);
  });

  it('без справочника: хост из адреса, сбой по признакам ответа', () => {
    const got = facts([...exchange(T0, `${LEDGER}/v1/charge`, { status: 502, resp: 'bad gateway' }), ...exchange(T0 + 100, `${LEDGER}/v1/charge`, { resp: { result: 'ok' } })], null);
    expect(got.map((f) => [f.outcome, f.rowKey])).toEqual([
      ['error', 'h:|ledger.test.example:8080'],
      ['success', 'h:|ledger.test.example:8080'],
    ]);
    expect(got[0]!.cause).toEqual({ kind: 'http', title: null, http: 502, code: null });
  });

  it('отправка без ответа: далеко от края — «ответа нет»; у края — не считается, а у края «сейчас» — ожидает ответа', () => {
    const end = T0 + 600_000;
    const records = [...exchange(T0, `${LEDGER}/v1/charge`, { status: null }), ...exchange(end - 5_000, `${LEDGER}/v1/charge`, { status: null })];
    const far = facts(records, resolver, { live: false }, end);
    expect(far.map((f) => f.outcome)).toEqual(['error', null]);
    expect(far[0]!.cause).toEqual({ kind: 'no-response', title: null, http: null, code: null });
    expect(facts(records, resolver, { live: true }, end).map((f) => f.outcome)).toEqual(['error', 'pending']);
  });

  it('ответ без отправки (отправка в прошлом окне) считается по времени ответа', () => {
    const resp = rec({ kind: 'response', timeMs: T0 + 50, method: 'POST', uri: `${LEDGER}/v1/charge`, status: 200, body: '{"result":"ok"}' });
    expect(facts([resp])).toEqual([expect.objectContaining({ outcome: 'success', atMs: T0 + 50 })]);
  });

  it('записи не обменов не дают обменов', () => {
    expect(facts([rec({ kind: 'log', timeMs: T0, message: 'hello' }), rec({ kind: 'incoming', timeMs: T0, method: 'GET', uri: '/x' })])).toEqual([]);
  });
});

const fact = (rowKey: string, outcome: 'success' | 'error' | 'pending', cause: ExchangeFact['cause'] = null, atMs = T0): ExchangeFact & { outcome: typeof outcome } => ({
  rowKey,
  system: { key: rowKey, name: rowKey.toUpperCase() },
  method: null,
  host: `${rowKey}.test.example`,
  atMs,
  outcome,
  cause,
});
const NO_FUNDS = { kind: 'rule' as const, title: 'Недостаточно средств', http: null, code: null };
const HTTP500 = { kind: 'http' as const, title: null, http: 500, code: null };

describe('сложение по строкам', () => {
  it('счётчики по видам, сбои, доля по точкам, частые причины и примеры: сначала со сбоем, один запрос один раз', () => {
    const agg = new DigestAggregator(3);
    agg.add(fact('a', 'success'), 0, { correlationId: 'c1', fromMs: T0, toMs: T0 + 10 });
    agg.add(fact('a', 'error', NO_FUNDS), 1, { correlationId: 'c2', fromMs: T0, toMs: T0 + 20 });
    agg.add(fact('a', 'error', NO_FUNDS), 2, { correlationId: 'c2', fromMs: T0, toMs: T0 + 30 });
    agg.add(fact('a', 'error', HTTP500), 2, { correlationId: 'c3', fromMs: T0, toMs: T0 + 15 });
    agg.add(fact('a', 'pending'), 2, null);
    agg.add(fact('b', 'success'), 0, null);
    const { rows, totals } = agg.result();
    expect(rows.map((r) => r.key)).toEqual(['a', 'b']);
    const a = rows[0]!;
    expect(a).toMatchObject({ total: 5, failures: 3, counts: { success: 1, error: 3, pending: 1 }, host: 'a.test.example' });
    expect(a.trend).toEqual([{ success: 1 }, { error: 1 }, { error: 2, pending: 1 }]);
    expect(a.errors).toEqual([
      { ...NO_FUNDS, count: 2 },
      { ...HTTP500, count: 1 },
    ]);
    expect(a.examples.map((x) => [x.correlationId, x.outcome])).toEqual([
      ['c2', 'error'],
      ['c3', 'error'],
      ['c1', 'success'],
    ]);
    expect(totals).toEqual({ total: 6, counts: { success: 2, error: 3, pending: 1 }, failures: 3, systems: 2, rows: 2 });
  });

  it('порядок: по сбоям, затем по обменам; предел строк режет таблицу, а не итог', () => {
    const agg = new DigestAggregator(1);
    for (let i = 0; i < MAX_DIGEST_ROWS + 5; i++) agg.add(fact(`s${String(i).padStart(3, '0')}`, 'success'), 0, null);
    agg.add(fact('z', 'error', HTTP500), 0, null);
    agg.add(fact('y', 'success'), 0, null);
    agg.add(fact('y', 'success'), 0, null);
    const { rows, totals } = agg.result();
    expect(rows).toHaveLength(MAX_DIGEST_ROWS);
    expect(rows[0]!.key).toBe('z');
    expect(rows[1]!.key).toBe('y');
    expect(totals.rows).toBe(MAX_DIGEST_ROWS + 7);
    expect(totals.total).toBe(MAX_DIGEST_ROWS + 8);
  });

  it('сбой — только виды из DIGEST_FAILURES: ожидание ответа сбоем не считается', () => {
    expect([...DIGEST_FAILURES]).toEqual(['error']);
    const agg = new DigestAggregator(1);
    agg.add(fact('a', 'pending'), 0, null);
    expect(agg.result().rows[0]!.failures).toBe(0);
  });
});
