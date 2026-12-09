// Фраза о запросе, «Что делать» и свёрнутые шаги шкалы глазами браузера.
import { buildTrace, type ViewRecord } from '@threadline/core/search';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { decisiveStep } from './story.ts';
import { StorySentence } from './StorySentence.tsx';
import { TraceTimeline } from './TraceTimeline.tsx';
import { WhatToDo } from './WhatToDo.tsx';

let seq = 0;
function rec(kind: ViewRecord['kind'], offsetMs: number, over: Partial<ViewRecord> = {}): ViewRecord {
  seq += 1;
  return { id: `v${seq}`, tsNs: String(seq), timeMs: 1_762_000_000_000 + offsetMs, offsetMs, kind, title: kind, message: kind, level: 'INFO', isError: false, component: 'api', gateway: false, correlationId: 'c1', requestId: 'rid', http: null, sections: { headers: null, body: null, payload: null, context: null }, raw: '{}', match: null, ...over };
}
function exchange(at: number, host: string, status: number): ViewRecord[] {
  const uri = `http://${host}/v1/op`;
  const send = rec('send', at, { title: `POST ${host}/v1/op`, http: { method: 'POST', uri, status: null, durationMs: 10, pairId: null, noResponse: false, pending: false } });
  const resp = rec('response', at + 10, { title: `POST ${host}/v1/op → ${status}`, isError: status >= 400, http: { method: 'POST', uri, status, durationMs: 10, pairId: send.id, noResponse: false, pending: false } });
  send.http = { ...send.http!, pairId: resp.id };
  return [send, resp];
}
const records = [rec('incoming', 0, { title: 'POST /v1/payments', http: { method: 'POST', uri: '/v1/payments', status: null, durationMs: null, pairId: null, noResponse: false, pending: false } }), ...exchange(10, 'a.pay.example', 200), ...exchange(300, 'b.pay.example', 200), ...exchange(800, 'c.pay.example', 500)];
const trace = buildTrace(records);
const byId = new Map(records.map((r) => [r.id, r]));
const decisive = decisiveStep(trace, byId);
const timeline = (selected: string | null) => renderToStaticMarkup(<TraceTimeline trace={trace} byId={byId} selected={selected} decisive={decisive} onSelect={() => {}} onOpen={() => {}} />);

describe('шкала: прошедшие шаги свёрнуты', () => {
  it('одна строка «N шагов прошли · время», решающий шаг и вход на виду', () => {
    const html = timeline(decisive);
    expect(html).toContain('data-fold=');
    expect(html).toContain('data-count="2"');
    expect(html).toContain('2 шага прошли · 0,3 с');
    expect(html).toContain('Показать шаги');
    expect(html).toContain(`data-step="${decisive}"`);
    expect(html).toContain(`data-step="${records[0]!.id}"`);
    // Свёрнутых шагов нет в списке, строка свёртки — тоже вариант списка, без выбора.
    expect(html).not.toContain(`data-step="${records[1]!.id}"`);
    expect(html).toMatch(/role="option" aria-selected="false" tabindex="-1" data-fold=/);
  });

  it('выбранный шаг внутри свёрнутых: строка раскрыта', () => {
    const html = timeline(records[3]!.id);
    expect(html).not.toContain('data-fold=');
    expect(html).toContain(`data-step="${records[1]!.id}"`);
  });
});

describe('фраза о запросе', () => {
  const step = { id: 'x', how: 'answer' as const, system: 'Шлюз оплаты', external: true, outcome: 'cancelled', index: 5, total: 6 };

  it('решающая часть нажимается и переносится вместе с фразой', () => {
    const html = renderToStaticMarkup(<StorySentence kind="error" subject="Оплата QR" step={step} result="платёж не проведён" onStep={() => {}} />);
    expect(html).toContain('role="button"');
    expect(html).toContain('tabindex="0"');
    expect(html.replace(/<[^>]+>/g, '').replace(/\u00a0/g, ' ')).toBe('Оплата QR → система «Шлюз оплаты» ответила «cancelled» на шаге 5 из 6 → платёж не проведён');
  });

  it('без перехода к шагу — просто текст; коды тихо в конце', () => {
    const html = renderToStaticMarkup(<StorySentence kind="error" subject="Оплата QR" step={step} result="запрос не выполнен" codes={['HTTP 409']} />);
    expect(html).not.toContain('role="button"');
    expect(html).toContain(' · HTTP 409');
  });

  it('успех: сколько шагов и за сколько', () => {
    const html = renderToStaticMarkup(<StorySentence kind="success" subject="Новый перевод" step={null} result={null} passed={6} durationMs={1200} />);
    expect(html.replace(/<[^>]+>/g, '').replace(/\u00a0/g, ' ')).toBe('Новый перевод: все 6 шагов прошли за 1,2 с');
  });
});

describe('«Что делать»', () => {
  it('текст целиком, без подсказки и без обрезки по умолчанию', () => {
    const text = 'Снять холд. '.repeat(40).trim();
    const html = renderToStaticMarkup(<WhatToDo text={text} />);
    expect(html).toContain(text);
    expect(html).not.toContain('title=');
    expect(html).not.toContain('line-clamp');
    expect(html).toContain('data-testid="reason-action"');
  });
});
