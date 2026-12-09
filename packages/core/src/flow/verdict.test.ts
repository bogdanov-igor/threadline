// Итог страницы запроса: решающий шаг, отказ, повтор и тихие неудачи; те же виды на узлах графа.
import { describe, expect, it } from 'vitest';
import { callKey, decisiveReason, recoveredAttempts, statusOfReasons } from '../search/verdict.ts';
import type { ErrorReason } from '../search/api.ts';
import { visibleGraph } from './budget.ts';
import { failureLook, type FlowGraph, type FlowNode } from './model.ts';
import { FlowFixture, name, sys } from './test-flow.ts';
import { markLook, traceVerdict } from './verdict.ts';

const LEDGER = 'https://ledger.pay.example:8443/api/v1/hold';
const ACQ = 'https://api.acquirer.example/api/payments';
const rootNodes = (g: FlowGraph): FlowNode[] => g.root.nodes.map((id) => g.nodes[id]!);
const verdictOf = (f: FlowFixture) => traceVerdict(f.trace(), new Map(f.view().map((r) => [r.id, r])));
const declined = { name: name(sys('acquirer', 'Эквайер'), { id: 7, name: 'Оплата' }), outcome: { kind: 'decline' as const, text: 'Не хватает средств' }, error: { title: 'Не хватает средств', severity: 'decline' as const } };

describe('повторы и решающая причина', () => {
  const at = (key: string | null, startMs: number, endMs: number, failed: boolean, pending = false) => ({ key, startMs, endMs, failed, pending });

  it('ошибки попыток подряд сняты удачной последней; без удачной — не сняты', () => {
    expect([...recoveredAttempts([at('a', 0, 10, true), at('a', 20, 30, true), at('a', 40, 50, false)])]).toEqual([0, 1]);
    expect([...recoveredAttempts([at('a', 0, 10, true), at('a', 20, 30, true)])]).toEqual([]);
    // Ответ последней ещё может прийти: попытка не прошла.
    expect([...recoveredAttempts([at('a', 0, 10, true), at('a', 20, 20, false, true)])]).toEqual([]);
  });

  it('другой вызов между попытками, перекрытие и вызов без ключа повтор прерывают', () => {
    expect([...recoveredAttempts([at('a', 0, 10, true), at('b', 12, 15, false), at('a', 20, 30, false)])]).toEqual([]);
    expect([...recoveredAttempts([at('a', 0, 30, true), at('a', 10, 40, false)])]).toEqual([]);
    expect([...recoveredAttempts([at(null, 0, 10, true), at(null, 20, 30, false)])]).toEqual([]);
  });

  it('ключ вызова: метод, хост и путь без строки запроса, действие', () => {
    expect(callKey('post', 'https://a.example:8443/v1/x?y=1', 'getCard')).toBe('POST a.example:8443/v1/x|getCard');
    expect(callKey('POST', null, '')).toBeNull();
  });

  it('решает первая причина обмена, без неё — первая запись; отказ — по справочнику', () => {
    const level: ErrorReason = { kind: 'level', text: 'WARNING' };
    const decline: ErrorReason = { kind: 'outcome', text: 'Отказ', error: { source: 'external', rule: null, title: 'Отказ', action: null, severity: 'decline', partnerCode: null, raw: { http: null, code: null, text: null } } };
    const http: ErrorReason = { kind: 'http', text: 'HTTP 500' };
    expect(decisiveReason([level, decline, http])).toBe(decline);
    expect(decisiveReason([{ kind: 'pending', text: '' }, level])).toBe(level);
    // Причина повтора решает, только если других нет.
    const retried: ErrorReason = { kind: 'http', text: 'HTTP 503', retried: true };
    expect(decisiveReason([retried, level])).toBe(level);
    expect(decisiveReason([retried])).toBe(retried);
    expect(statusOfReasons([retried])).toBe('error');
    expect(statusOfReasons([level, decline, http])).toBe('decline');
    expect(statusOfReasons([http, decline])).toBe('error');
    expect(statusOfReasons([{ kind: 'pending', text: '' }])).toBe('success');
  });
});

describe('traceVerdict: роли шагов', () => {
  it('удачный повтор: прежние попытки — повтор, красного нет', () => {
    const f = new FlowFixture();
    f.entry(0);
    const one = f.exchange(10, 20, { uri: LEDGER, status: 503 }).send;
    const two = f.exchange(30, 40, { uri: LEDGER, status: 500 }).send;
    f.exchange(50, 60, { uri: LEDGER });
    const v = verdictOf(f);
    // Красного шага нет, но ошибка была: итог как у сводки — «Сбой».
    expect(v).toMatchObject({ status: 'error', decisive: null });
    expect(v.marks.get(one.id)).toEqual({ failure: 'error', role: 'retry' });
    expect(markLook(v.marks.get(two.id)!)).toBe('retry');
  });

  it('попытки без ответа, затем удачная: тоже повтор, хотя на шкале шаг без ответа тянется до конца запроса', () => {
    const f = new FlowFixture();
    f.entry(0);
    const one = f.exchange(10, null, { uri: LEDGER }).send;
    const two = f.exchange(5_000, null, { uri: LEDGER }).send;
    f.exchange(9_000, 9_400, { uri: LEDGER });
    const v = verdictOf(f);
    expect(v.decisive).toBeNull();
    expect(v.marks.get(one.id)?.role).toBe('retry');
    expect(v.marks.get(two.id)?.role).toBe('retry');
    const group = rootNodes(f.graph())[1]!;
    expect(group.group?.kind).toBe('retry');
    expect(group.group?.representative).not.toBe(one.id);
  });

  it('решающий — первый неудачный обмен; запись с ошибкой после него — другая неудача', () => {
    const f = new FlowFixture();
    f.entry(0);
    const log0 = f.log(5, 'config is stale', { level: 'WARNING', isError: true });
    const bad = f.exchange(10, 20, { uri: LEDGER, status: 500 }).send;
    const log1 = f.log(25, 'ledger failed', { level: 'ERROR', isError: true });
    const v = verdictOf(f);
    expect(v).toMatchObject({ status: 'error', decisive: bad.id });
    expect(v.marks.get(log0.id)?.role).toBe('minor');
    expect(markLook(v.marks.get(log1.id)!)).toBe('minor');
  });

  it('решающий отказ: итог «Отказ», вид — отказ', () => {
    const f = new FlowFixture();
    f.entry(0);
    const send = f.exchange(10, 20, { uri: ACQ, respCatalog: declined }).send;
    const v = verdictOf(f);
    expect(v).toMatchObject({ status: 'decline', decisive: send.id });
    expect(markLook(v.marks.get(send.id)!)).toBe('decline');
  });
});

describe('граф: красный — только решающий шаг', () => {
  it('две ошибки разных систем: вторая — тихая', () => {
    const f = new FlowFixture();
    f.entry(0);
    f.exchange(10, 20, { uri: LEDGER, status: 500 });
    f.exchange(30, 40, { uri: ACQ, status: 502 });
    const [, first, second] = rootNodes(f.graph());
    expect(failureLook(first!.outcome)).toBe('danger');
    expect(second!.outcome).toMatchObject({ tone: 'error', look: 'minor' });
  });

  it('отказ — жёлтый, не красный', () => {
    const f = new FlowFixture();
    f.entry(0);
    f.exchange(10, 20, { uri: ACQ, respCatalog: declined });
    const node = rootNodes(f.graph())[1]!;
    expect(node.outcome).toMatchObject({ tone: 'error', look: 'decline', reason: 'Не хватает средств' });
  });

  it('повторы с удачной последней попыткой: группа успешна, клетки прежних попыток — повтор', () => {
    const f = new FlowFixture();
    f.entry(0);
    f.exchange(10, 20, { uri: LEDGER, status: 503 });
    f.exchange(30, 40, { uri: LEDGER, status: 503 });
    const last = f.exchange(50, 60, { uri: LEDGER }).send;
    const g = f.graph();
    const group = rootNodes(g)[1]!;
    expect(group.group?.kind).toBe('retry');
    expect(group.outcome.tone).toBe('success');
    expect(group.group?.errors).toBe(0);
    expect(group.group?.representative).toBe(last.id);
    const cells = visibleGraph(g, new Set()).nodes.find((n) => n.id === group.id)!.attempts!;
    expect(cells.map((c) => c.look ?? null)).toEqual(['retry', 'retry', null]);
  });
});
