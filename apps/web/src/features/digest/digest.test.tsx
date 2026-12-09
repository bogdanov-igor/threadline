// Сводка в интерфейсе: подписи строк и причин, точки линии хода, CSV, слова о прочитанной части периода, таблица у разных ролей.
import type { DigestRow, DigestState } from '@threadline/core/digest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip.tsx';
import { loadBundle } from '@/i18n/bundles.ts';
import i18n from '@/i18n/index.ts';
import type { Selection } from '@/lib/selection.ts';
import { DigestResult } from './DigestPage.tsx';
import { causeText, csvName, digestCsv, leaderOf, rowName, shareOf, trendOf } from './model.ts';

const H = 3_600_000;
const T = Date.UTC(2026, 10, 2, 9, 0, 0);
const t = i18n.t.bind(i18n);

beforeAll(async () => {
  await loadBundle('digest');
});

const row = (p: Partial<DigestRow> & Pick<DigestRow, 'key'>): DigestRow => ({ system: null, method: null, host: null, total: 0, counts: {}, failures: 0, trend: [{}, {}, {}], errors: [], examples: [], ...p });

const CARD = row({
  key: 'm:3',
  system: { key: 'processor', name: 'Card processor' },
  method: { id: 3, name: 'Card number by token' },
  host: 'processor.pay.example:8443',
  total: 40,
  counts: { success: 33, error: 6, pending: 1 },
  failures: 6,
  trend: [{ success: 10 }, { success: 11, error: 2 }, { success: 12, error: 4, pending: 1 }],
  errors: [
    { kind: 'rule', title: 'Card not found at the processor', http: null, code: null, count: 5 },
    { kind: 'http', title: null, http: 502, code: null, count: 1 },
  ],
  examples: [{ correlationId: '6312345678901', fromMs: T - H, toMs: T - H + 900, outcome: 'error' }],
});
const OTHER = row({ key: 'h:ledger|ledger.pay.example:8080', system: { key: 'ledger', name: 'Payment core' }, host: 'ledger.pay.example:8080', total: 10, counts: { success: 10 }, trend: [{ success: 3 }, { success: 3 }, { success: 4 }] });

const state = (p: Partial<DigestState> = {}): DigestState => ({
  id: 'd1',
  status: 'done',
  period: { preset: '24h', fromMs: T - 3 * H, toMs: T, bucketMs: H, retentionDays: null },
  startedAt: T,
  finishedAt: T + 4000,
  progress: { windowsDone: 12, windowsTotal: 12 },
  coverage: { linesRead: 1234, share: 1, buckets: [1, 1, 1], windowsRead: 12, windowsTotal: 12, windowsSkipped: 0, stoppedBy: null, filtered: true, limits: { maxLines: 200_000, maxSeconds: 120 } },
  catalog: true,
  totals: { total: 50, counts: { success: 43, error: 6, pending: 1 }, failures: 6, systems: 2, rows: 2 },
  rows: [CARD, OTHER],
  error: null,
  ...p,
});

const selection = { project: { id: 'pay', name: 'Demo Pay', timezone: 'UTC', retentionDays: 30, environments: [] }, env: { id: 'demo', name: 'Demo', kind: 'single' }, stand: undefined } as unknown as Selection;

/** Неразрывные пробелы чисел и процентов — обычными: проверки читаются как текст на экране. */
const render = (s: DigestState) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <StaticRouter location="/pay/demo/summary">
        <TooltipProvider>
          <DigestResult s={s} selection={selection} />
        </TooltipProvider>
      </StaticRouter>
    </QueryClientProvider>,
  ).replace(/[\u00a0\u202f]/g, ' ');

describe('подписи', () => {
  it('строка: система и метод; методы не из справочника; хост без системы; у Бизнеса — общие слова', () => {
    expect(rowName(t, CARD)).toEqual({ system: 'Card processor', method: 'Card number by token', named: true });
    expect(rowName(t, OTHER)).toEqual({ system: 'Payment core', method: null, named: false });
    expect(rowName(t, row({ key: 'h:|kyc.example', host: 'kyc.example' })).system).toBe('kyc.example');
    expect(rowName(t, row({ key: 'unknown' })).system).toBe('Системы не из справочника');
  });

  it('причина: заголовок правила, HTTP-статус, код, «ответ не получен», без описания', () => {
    expect(causeText(t, CARD.errors[0]!)).toBe('Card not found at the processor');
    expect(causeText(t, CARD.errors[1]!)).toBe('HTTP 502');
    expect(causeText(t, { kind: 'code', title: null, http: null, code: 'E77' })).toBe('код E77');
    expect(causeText(t, { kind: 'no-response', title: null, http: null, code: null })).toBe('Ответ не получен');
    expect(causeText(t, { kind: 'other', title: null, http: null, code: null })).toBe('Без описания в справочнике');
  });

  it('доля и ведущая строка', () => {
    expect(shareOf(6, 40)).toBe(0.15);
    expect(shareOf(0, 0)).toBe(0);
    expect(leaderOf([CARD, OTHER])).toBe(CARD);
    expect(leaderOf([OTHER])).toBeNull();
  });

  it('точки линии хода: обращения, сбои и прочитанная доля, границы от конца периода', () => {
    const pts = trendOf(CARD, state({ coverage: { ...state().coverage, buckets: [1, 0.5, 0] } }));
    expect(pts.map((p) => [p.total, p.failures, p.coverage])).toEqual([
      [10, 0, 1],
      [13, 2, 0.5],
      [17, 4, 0],
    ]);
    expect(pts[2]).toMatchObject({ fromMs: T - H, toMs: T });
  });
});

describe('CSV', () => {
  it('заголовок на языке интерфейса, строки как на экране, кавычки и защита от формул', () => {
    const csv = digestCsv(t, state({ rows: [CARD, { ...OTHER, system: { key: 'x', name: '=HYPERLINK("a")' } }] }));
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('Система,Метод,Хост,Обращений,Сбоев,Отказов,"Доля сбоев, %",Успешно,Ждут ответа,Частые причины,Примеры (correlation_id)');
    expect(lines[1]).toBe('Card processor,Card number by token,processor.pay.example:8443,40,6,0,15.0,33,1,"Card not found at the processor × 5; HTTP 502 × 1",6312345678901');
    expect(lines[2]).toBe(`"'=HYPERLINK(""a"")",Методы не из справочника,ledger.pay.example:8080,10,0,0,0.0,10,0,,`);
  });

  it('без хостов (Бизнес) — без колонки хоста; имя файла', () => {
    const biz = digestCsv(t, state({ rows: [{ ...CARD, host: null }] }));
    expect(biz).not.toContain('Хост');
    expect(csvName('pay', 'demo', state())).toBe('summary-pay-demo-24h-2026-11-02.csv');
  });
});

describe('готовая сводка на экране', () => {
  it('слова: обращения, системы, сбои, ведущий метод; весь период прочитан', () => {
    const html = render(state());
    expect(html).toContain('За 24 часа Threadline увидел 50 обращений к 2 системам.');
    expect(html).toContain('Не удались 6, это 12 %.');
    expect(html).toContain('Чаще всего не удаётся «Card number by token» у системы «Card processor»: 6 раз.');
    expect(html).toContain('Прочитан весь период: 1234 строки.');
    expect(html).toContain('Читались только строки отправок и ответов.');
    expect(html).not.toContain('data-partial');
  });

  it('честная пометка: прочитано не всё — сколько строк, какая доля и почему', () => {
    const s = state({ coverage: { ...state().coverage, linesRead: 120_000, share: 0.64, stoppedBy: 'lines', limits: { maxLines: 120_000, maxSeconds: 120 } } });
    const html = render(s);
    expect(html).toContain('Прочитано 120 000 строк, это 64 % периода; остальное не уместилось в предел в 120 000 строк.');
    expect(html).toContain('без досчёта');
    const time = render(state({ coverage: { ...state().coverage, share: 0.3, stoppedBy: 'time' } }));
    expect(time).toContain('остальное не уместилось в предел 120 с.');
  });

  it('таблица у поддержки: хост, причины с кодом, пример ведёт на страницу запроса', () => {
    const html = render(state());
    expect(html.match(/data-testid="digest-row"/g)).toHaveLength(2);
    expect(html).toContain('processor.pay.example:8443');
    expect(html).toContain('HTTP 502');
    expect(html).toContain('href="/pay/demo/requests/6312345678901?from=');
    expect(html).toContain('1 ждёт ответа');
    expect(html).toContain('По часам');
  });

  it('таблица у Бизнеса: без хостов и кодов, общие слова', () => {
    const biz = state({
      rows: [
        { ...CARD, host: null, errors: [CARD.errors[0]!, { kind: 'other', title: null, http: null, code: null, count: 1 }] },
        row({ key: 'unknown', total: 5, counts: { success: 5 }, trend: [{}, {}, { success: 5 }] }),
      ],
    });
    const html = render(biz);
    expect(html).not.toMatch(/pay\.example|HTTP 5/);
    expect(html).toContain('Без описания в справочнике');
    expect(html).toContain('Системы не из справочника');
  });

  it('без справочника — пометка; без обращений — пустое состояние вместо таблицы', () => {
    expect(render(state({ catalog: false }))).toContain('Справочник не подключён');
    const empty = render(state({ rows: [], totals: { total: 0, counts: {}, failures: 0, systems: 0, rows: 0 } }));
    expect(empty).toContain('Обращений к системам не видно');
    expect(empty).not.toContain('data-testid="digest-table"');
  });
});
