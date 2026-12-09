import type { RequestSummary } from '@threadline/core/search';
import { describe, expect, it } from 'vitest';
import { listItems, MIN_REPEAT, REPEAT_GAP_MS, repeatKey, runOf } from './repeats.ts';

const USER = '0192f0a1-0000-7d3e-8f40-5a6b7c8d9e0f';
const qr = (n: number) => `7c1e2d3f-0000-4a5b-9c8d-${String(n).padStart(12, '0')}`;
const T0 = Date.UTC(2026, 10, 2, 10, 0, 0);

/** Опрос статуса: n-й запрос через n секунд после T0. */
const poll = (n: number, over: Partial<RequestSummary> = {}): RequestSummary => ({
  correlationId: `poll-${n}`,
  firstMs: T0 + n * 1000,
  lastMs: T0 + n * 1000 + 40,
  durationMs: 40,
  incoming: { method: 'GET', path: `/v1/users/${USER}/qr/${qr(1)}` },
  component: 'wallet',
  recordCount: 3,
  status: 'success',
  kind: 'incoming',
  reasons: [],
  match: 'exact',
  incomplete: false,
  ...over,
});

/** От новых к старым, как в списке. */
const newestFirst = (rows: RequestSummary[]) => [...rows].sort((a, b) => b.firstMs - a.firstMs);
const shape = (rows: RequestSummary[]) => listItems(newestFirst(rows)).map((it) => (it.kind === 'run' ? `×${it.run.rows.length}` : it.row.correlationId));

describe('повторы в списке запросов', () => {
  it('одинаковые успешные запросы подряд — одна строка; от новых к старым, ключ — самый свежий', () => {
    const items = listItems(newestFirst(Array.from({ length: 240 }, (_, n) => poll(n))));
    expect(items).toHaveLength(1);
    const run = items[0]!.kind === 'run' ? items[0]!.run : null;
    expect(run?.rows).toHaveLength(240);
    expect(run?.id).toBe('poll-239');
    expect(run?.rows.at(-1)?.correlationId).toBe('poll-0');
  });

  it('сбой посреди повтора разбивает его и остаётся отдельной строкой', () => {
    const rows = Array.from({ length: 10 }, (_, n) => (n === 4 ? poll(n, { status: 'error', reasons: [{ kind: 'http', text: 'HTTP 502' }] }) : poll(n)));
    expect(shape(rows)).toEqual(['×5', 'poll-4', '×4']);
  });

  it('отказ тоже не сворачивается', () => {
    const rows = Array.from({ length: 6 }, (_, n) => poll(n, n % 2 === 0 ? { status: 'decline', reasons: [{ kind: 'business', text: 'отказ' }] } : {}));
    expect(shape(rows).every((x) => x.startsWith('poll-'))).toBe(true);
  });

  it(`короче ${MIN_REPEAT} запросов не сворачивается`, () => {
    expect(shape([poll(0), poll(1)])).toEqual(['poll-1', 'poll-0']);
    expect(shape([poll(0), poll(1), poll(2)])).toEqual(['×3']);
  });

  it('другой метод, путь, компонент или среда прерывают повтор; значения в пути — нет', () => {
    const other = [
      { incoming: { method: 'POST', path: `/v1/users/${USER}/qr/${qr(1)}` } },
      { incoming: { method: 'GET', path: `/v1/users/${USER}/qr/${qr(1)}/confirm` } },
      { component: 'api' },
      { env: 'test' },
    ] satisfies Partial<RequestSummary>[];
    for (const over of other) {
      expect(shape([poll(0), poll(1), poll(2, over), poll(3), poll(4)]), JSON.stringify(over)).toEqual(['poll-4', 'poll-3', 'poll-2', 'poll-1', 'poll-0']);
    }
    const ids = [poll(0), poll(1, { incoming: { method: 'GET', path: `/v1/users/${USER}/qr/${qr(2)}` } }), poll(2)];
    expect(shape(ids)).toEqual(['×3']);
  });

  it('пометки строки — часть итога: «ответ ещё не пришёл» и «записи неполные» не сворачиваются, неточное совпадение — отдельный повтор', () => {
    expect(repeatKey(poll(0, { reasons: [{ kind: 'pending', text: 'ответ ещё не пришёл' }] }))).toBeNull();
    expect(repeatKey(poll(0, { incomplete: true }))).toBeNull();
    expect(repeatKey(poll(0, { incoming: null }))).toBeNull();
    expect(repeatKey(poll(0, { match: 'inexact' }))).not.toBe(repeatKey(poll(0)));
    expect(repeatKey(poll(0, { kind: 'maybe-cached' }))).not.toBe(repeatKey(poll(0)));
  });

  it('пауза больше предела и смена дня разбивают повтор', () => {
    const gap = [poll(0), poll(1), poll(2), poll(3, { firstMs: T0 + 2000 + REPEAT_GAP_MS + 1 }), poll(4, { firstMs: T0 + 3000 + REPEAT_GAP_MS + 1 })];
    expect(shape(gap)).toEqual(['poll-4', 'poll-3', '×3']);
    const rows = newestFirst(Array.from({ length: 6 }, (_, n) => poll(n)));
    const days = rows.map((_, i) => (i < 3 ? 'Сегодня' : 'Вчера'));
    expect(listItems(rows, days).map((it) => it.kind)).toEqual(['run', 'run']);
  });

  it('повтор находится по ключу любой своей строки', () => {
    const items = listItems(newestFirst([poll(0), poll(1), poll(2), poll(3, { status: 'error' })]));
    expect(runOf(items, 'poll-0')?.id).toBe('poll-2');
    expect(runOf(items, 'poll-3')).toBeNull();
  });
});
