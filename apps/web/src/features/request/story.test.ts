import { buildTrace, type RecordCatalog, type RequestSummary, type ViewRecord } from '@threadline/core/search';
import { describe, expect, it } from 'vitest';
import { decisiveStep, openingStep, passedStep, reasonRows, requestStory, stepPhrase, storyText, timelineRows, type StoryInput, type StoryStep } from './story.ts';
import { operationsByTarget } from './trace-model.ts';

/** Неразрывные пробелы фразы — обычными: так читается ожидание. */
const plain = (text: string) => text.replace(/\u00a0/g, ' ');

// Записи выдуманы; вид — как отдаёт сервер (ViewRecord).

let seq = 0;
function rec(kind: ViewRecord['kind'], offsetMs: number, over: Partial<ViewRecord> = {}): ViewRecord {
  seq += 1;
  return {
    id: `s${seq}`,
    tsNs: String(seq),
    timeMs: 1_762_000_000_000 + offsetMs,
    offsetMs,
    kind,
    title: kind,
    message: kind,
    level: 'INFO',
    isError: false,
    component: 'api',
    gateway: false,
    correlationId: 'c1',
    requestId: 'rid',
    http: null,
    sections: { headers: null, body: null, payload: null, context: null },
    raw: '{"message":"x"}',
    match: null,
    ...over,
  };
}

const http = (uri: string, over: Partial<NonNullable<ViewRecord['http']>> = {}): NonNullable<ViewRecord['http']> => ({ method: 'POST', uri, status: null, durationMs: null, pairId: null, noResponse: false, pending: false, ...over });

/** Обмен: отправка и ответ со статусом и телом. */
function exchange(at: number, host: string, status: number, body = '{"result":"ok"}', catalog?: RecordCatalog): ViewRecord[] {
  const uri = `http://${host}:9191/v1/op`;
  const send = rec('send', at, { title: `POST ${host}:9191/v1/op`, http: http(uri), ...(catalog ? { catalog } : {}) });
  const resp = rec('response', at + 10, { title: `POST ${host}:9191/v1/op → ${status}`, isError: status >= 400, http: http(uri, { status, durationMs: 10, pairId: send.id }), sections: { headers: null, body, payload: null, context: null }, ...(catalog ? { catalog } : {}) });
  send.http = { ...send.http!, pairId: resp.id, durationMs: 10 };
  return [send, resp];
}

const incoming = () => rec('incoming', 0, { title: 'POST /v1/payments', http: http('/v1/payments', { method: 'POST' }) });

/** Вход, три обмена без ошибки, отказ ядра, ещё один обмен без ошибки. */
function failing() {
  const records = [incoming(), ...exchange(10, 'switch.pay.example', 200), ...exchange(30, 'fraud.pay.example', 200), ...exchange(50, 'kyc.pay.example', 200), ...exchange(70, 'ledger.pay.example', 422, '{"result":"error","error":{"code":12,"message":"Insufficient funds"}}'), ...exchange(90, 'notify.pay.example', 200)];
  return { records, trace: buildTrace(records), byId: new Map(records.map((r) => [r.id, r])) };
}

const summary = (over: Partial<RequestSummary> = {}): RequestSummary => ({
  correlationId: 'c1',
  firstMs: 0,
  lastMs: 100,
  durationMs: 100,
  incoming: { method: 'POST', path: '/v1/payments' },
  component: 'api',
  recordCount: 11,
  status: 'error',
  kind: 'incoming',
  reasons: [{ kind: 'business', text: 'error 12: Insufficient funds · POST ledger.pay.example:9191/v1/op' }],
  match: 'exact',
  incomplete: false,
  ...over,
});

function story(s: RequestSummary, records: ViewRecord[], brief = false) {
  const trace = buildTrace(records);
  const byId = new Map(records.map((r) => [r.id, r]));
  const decisive = decisiveStep(trace, byId);
  const exchanges = trace.steps.filter((x) => x.kind !== 'log');
  const input: StoryInput = { s, trace, byId, brief, decisive, stepNumber: { order: new Map(exchanges.map((x, i) => [x.id, i + 1])), total: exchanges.length }, operations: operationsByTarget(trace, byId) };
  const { reasons, views, rows } = reasonRows(s, byId, false);
  return { decisive, trace, story: requestStory(input, rows, reasons, views) };
}

describe('решающий шаг', () => {
  it('ошибка — первый шаг с ошибкой; без ошибки — отправка, которая ждёт ответа; всё прошло — шага нет', () => {
    const { records, trace, byId } = failing();
    const ledger = trace.steps.find((x) => x.status === 422)!;
    expect(decisiveStep(trace, byId)).toBe(ledger.id);
    expect(openingStep(trace, byId)).toBe(ledger.id);

    const waiting = [incoming(), ...exchange(10, 'switch.pay.example', 200), rec('send', 30, { title: 'POST fraud.pay.example:9090/', http: http('http://fraud.pay.example:9090/', { noResponse: true, pending: true }) })];
    const wt = buildTrace(waiting);
    expect(decisiveStep(wt, new Map(waiting.map((r) => [r.id, r])))).toBe(waiting[3]!.id);

    const ok = records.filter((r) => !r.title.startsWith('POST ledger'));
    const okTrace = buildTrace(ok);
    const okById = new Map(ok.map((r) => [r.id, r]));
    expect(decisiveStep(okTrace, okById)).toBeNull();
    // Без решающего шага при открытии выбран вход.
    expect(openingStep(okTrace, okById)).toBe(ok[0]!.id);
  });
});

describe('свёрнутые шаги шкалы', () => {
  it('два и больше прошедших подряд — одна строка; вход, ошибка и одиночный шаг на виду', () => {
    const { trace, byId } = failing();
    const decisive = decisiveStep(trace, byId);
    const rows = timelineRows(trace.steps, byId, decisive, new Set());
    expect(rows.map((r) => (r.kind === 'fold' ? `fold:${r.steps.length}` : r.step.kind))).toEqual(['incoming', 'fold:3', 'exchange', 'exchange']);
    const fold = rows[1]!;
    expect(fold.kind === 'fold' && fold.startMs).toBe(10);
    expect(fold.kind === 'fold' && fold.endMs).toBe(60);
    // Раскрытая строка — шаги по одному.
    const opened = timelineRows(trace.steps, byId, decisive, new Set([fold.kind === 'fold' ? fold.key : '']));
    expect(opened.filter((r) => r.kind === 'step')).toHaveLength(trace.steps.length);
  });

  it('не сворачиваются ожидание ответа, «в обработке» справочника, ответ без отправки и любой незнакомый итог', () => {
    const pending: RecordCatalog = { name: null, error: null, outcome: { kind: 'pending', rule: { id: 1, level: 'method' }, text: 'В обработке', action: null }, ids: [], status: null };
    const records = [incoming(), ...exchange(10, 'a.pay.example', 200), ...exchange(30, 'b.pay.example', 200, '{}', pending)];
    const byId = new Map(records.map((r) => [r.id, r]));
    const steps = buildTrace(records).steps;
    expect(steps.map((s) => passedStep(s, byId))).toEqual([true, true, false]);
    // Итог, которого справочник пока не знает, шаг на виду оставляет.
    const strange = { ...pending, outcome: { ...pending.outcome!, kind: 'refused' } } as unknown as RecordCatalog;
    const other = [incoming(), ...exchange(10, 'a.pay.example', 200, '{}', strange)];
    const otherById = new Map(other.map((r) => [r.id, r]));
    expect(buildTrace(other).steps.map((s) => passedStep(s, otherById))).toEqual([true, false]);
    const waiting = rec('send', 5, { http: http('http://c.pay.example/', { noResponse: true, pending: true }) });
    expect(passedStep(buildTrace([waiting]).steps[0]!, new Map([[waiting.id, waiting]]))).toBe(false);
    const orphan = rec('response', 5, { title: 'POST d.pay.example/x → 200', http: http('http://d.pay.example/x', { status: 200 }) });
    expect(passedStep(buildTrace([orphan]).steps[0]!, new Map([[orphan.id, orphan]]))).toBe(false);
  });

  it('вызов, внутри которого ошибка, на виду: путь к ошибке не прячется', () => {
    const { trace, byId } = failing();
    const ledger = trace.steps.find((x) => x.status === 422)!;
    const steps = trace.steps.map((s) => (s.id === ledger.id ? { ...s, parentId: 'call', depth: 2 } : s));
    const call = { ...trace.steps[1]!, id: 'call', kind: 'call' as const, title: 'charge', depth: 1, recordIds: [] };
    const list = [...steps.slice(0, 4), call, ...steps.slice(4)];
    const rows = timelineRows(list, byId, ledger.id, new Set());
    expect(rows.some((r) => r.kind === 'step' && r.step.id === 'call')).toBe(true);
  });
});

describe('фраза о запросе', () => {
  const step = (over: Partial<StoryStep>): StoryStep => ({ id: 'x', how: 'answer', system: 'Шлюз оплаты', external: true, outcome: 'cancelled', index: 5, total: 6, ...over });

  it('решающая часть словами', () => {
    expect(plain(stepPhrase(step({})))).toBe('система «Шлюз оплаты» ответила «cancelled» на шаге 5 из 6');
    expect(plain(stepPhrase(step({ system: null })))).toBe('внешняя система ответила «cancelled» на шаге 5 из 6');
    expect(plain(stepPhrase(step({ system: 'Внешняя система' })))).toBe('внешняя система ответила «cancelled» на шаге 5 из 6');
    expect(plain(stepPhrase(step({ outcome: null })))).toBe('система «Шлюз оплаты» ответила ошибкой на шаге 5 из 6');
    expect(plain(stepPhrase(step({ how: 'no-answer' })))).toBe('система «Шлюз оплаты» не ответила на шаге 5 из 6');
    expect(plain(stepPhrase(step({ how: 'waiting', index: null })))).toBe('ждёт ответа от системы «Шлюз оплаты»');
    expect(plain(stepPhrase(step({ system: null, external: false, outcome: 'Connection refused' })))).toBe('ошибка «Connection refused» на шаге 5 из 6');
    expect(plain(stepPhrase(step({ system: null, external: false, outcome: null, name: 'Зачисление' })))).toBe('шаг 5 из 6 «Зачисление» не прошёл');
  });

  it('из причины: кто, что ответил, на каком шаге и чем кончилось; коды только в «Подробно»', () => {
    const { records } = failing();
    const full = story(summary(), records);
    expect(full.story.kind).toBe('error');
    expect(full.story.step?.id).toBe(full.decisive);
    expect(plain(storyText('Оплата', full.story, 100, String))).toBe('Оплата → система «ledger» ответила «Insufficient funds» на шаге 5 из 6 → запрос не выполнен');
    expect(full.story.codes).toEqual(['код 12']);
    expect(full.story.row).toBe(0);
    const brief = story(summary(), records, true);
    expect(brief.story.codes).toEqual([]);
  });

  it('действие справочника — строка «Что делать», текст справочника — слова ответа', () => {
    const { records } = failing();
    const error = { source: 'external' as const, rule: { id: 3, level: 'method' as const, kind: 'error' as const }, title: 'Недостаточно средств', action: 'Снять холд', severity: 'error' as const, partnerCode: null, raw: { http: 422, code: '12', text: 'Insufficient funds' } };
    const name = { source: 'external' as const, system: { key: 'ledger', name: 'Платёжное ядро', type: 'service' as const }, method: null, host: 'ledger.pay.example:9191' };
    const s = summary({ reasons: [{ kind: 'business', text: 'error 12: Insufficient funds · POST ledger.pay.example:9191/v1/op', name, error }] });
    const { story: st } = story(s, records);
    expect(plain(stepPhrase(st.step!))).toBe('система «Платёжное ядро» ответила «Недостаточно средств» на шаге 5 из 6');
    expect(st.action).toBe('Снять холд');
  });

  it('успех: сколько шагов и за сколько; ожидание — без итога', () => {
    const { records } = failing();
    const ok = records.filter((r) => !r.title.startsWith('POST ledger'));
    const done = story(summary({ status: 'success', reasons: [] }), ok);
    expect(done.story.kind).toBe('success');
    expect(plain(storyText('Новый перевод', done.story, 1200, () => '1,2 с'))).toBe('Новый перевод: все 5 шагов прошли за 1,2 с');

    const waiting = [incoming(), ...exchange(10, 'switch.pay.example', 200), rec('send', 30, { title: 'POST fraud.pay.example:9090/', http: http('http://fraud.pay.example:9090/', { noResponse: true, pending: true }) })];
    const pend = story(summary({ status: 'success', reasons: [{ kind: 'pending', text: 'ответ ещё не пришёл · POST fraud.pay.example:9090/' }] }), waiting);
    expect(pend.story.kind).toBe('pending');
    expect(pend.story.result).toBeNull();
    expect(plain(storyText('Новый перевод', pend.story, 0, String))).toBe('Новый перевод → ждёт ответа от системы «fraud» на шаге 3 из 3');
  });

  it('у шага нет своей причины: слова из итога самого шага', () => {
    const { records } = failing();
    const { story: st } = story(summary({ reasons: [] }), records);
    expect(st.row).toBe(-1);
    expect(st.step?.how).toBe('answer');
    expect(plain(stepPhrase(st.step!))).toMatch(/^система «ledger» ответила «.+» на шаге 5 из 6$/);
  });
});
