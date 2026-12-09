// Фон демо-набора для «Сводки»: обычные запросы Demo Pay за 29 суток до последних суток набора. Поиск за сутки этих записей
// не видит: все они старше суток от anchorMs. Набор создаётся при первом чтении такого времени, одинаковым при каждом запуске.
// Дни отличаются: выходные тише, в некоторые дни у партнёра сбой — линия хода сводки показывает их всплеском.

import { Builder, toRecords, type MockRecord } from './dataset-pay.ts';
import { rng } from './rand.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Сколько суток фона до последних суток набора. */
export const HISTORY_DAYS = 29;
/** Последний запрос фона начинается не позже стольких минут до границы суток: его записи туда не заходят. */
const EDGE_MS = 5 * MINUTE;

type Scenario = 'lookup' | 'lookup-failed' | 'card-info' | 'payment' | 'payment-declined' | 'acquirer-error' | 'fraud-timeout' | 'kyc-rejected' | 'transfer-fee' | 'worker';

const BASE: Record<Scenario, number> = {
  lookup: 5,
  'lookup-failed': 1,
  'card-info': 4,
  payment: 4,
  'payment-declined': 1,
  'acquirer-error': 0.4,
  'fraud-timeout': 0.3,
  'kyc-rejected': 0.6,
  'transfer-fee': 2,
  worker: 1,
};

/** Сбои партнёров по дням (сколько суток назад): во столько раз чаще обычного. */
const INCIDENTS: Record<number, Partial<Record<Scenario, number>>> = {
  3: { 'payment-declined': 4 },
  4: { 'payment-declined': 3 },
  9: { 'acquirer-error': 12 },
  10: { 'acquirer-error': 8 },
  17: { 'fraud-timeout': 10 },
  23: { 'lookup-failed': 5 },
};

function weighted(day: number): [Scenario, number][] {
  const boost = INCIDENTS[day] ?? {};
  return (Object.entries(BASE) as [Scenario, number][]).map(([k, w]) => [k, w * (boost[k] ?? 1)]);
}

/** Записи фона по возрастанию времени, все старше anchorMs − сутки. */
export function generatePayHistory(anchorMs: number): MockRecord[] {
  const r = rng(7_300_291);
  const b = new Builder(r);
  const edge = anchorMs - DAY;
  for (let day = HISTORY_DAYS; day >= 1; day--) {
    const dayStart = edge - day * DAY;
    const table = weighted(day);
    const sum = table.reduce((n, [, w]) => n + w, 0);
    // Выходные — по номеру суток набора, а не по календарю: картина не зависит от дня запуска.
    const quiet = day % 7 === 5 || day % 7 === 6;
    for (let h = 0; h < 24; h++) {
      const busy = h >= 8 && h <= 20;
      const count = Math.max(0, Math.round((busy ? 8 : 2) * (quiet ? 0.6 : 1) + r.next() - 0.5));
      for (let i = 0; i < count; i++) {
        const t = Math.min(dayStart + h * HOUR + r.int(0, HOUR - 1), edge - EDGE_MS);
        let roll = r.next() * sum;
        let pick: Scenario = 'lookup';
        for (const [k, w] of table) {
          roll -= w;
          if (roll <= 0) {
            pick = k;
            break;
          }
        }
        run(b, pick, t, r);
      }
    }
  }
  const edgeNs = BigInt(Math.trunc(edge)) * 1_000_000n;
  return toRecords(b.entries, edge, r)
    .filter((x) => x.tsNs < edgeNs)
    .sort((x, y) => (x.tsNs < y.tsNs ? -1 : x.tsNs > y.tsNs ? 1 : 0));
}

function run(b: Builder, kind: Scenario, t: number, r: ReturnType<typeof rng>): void {
  switch (kind) {
    case 'lookup':
    case 'lookup-failed':
      b.cardsLookup(t, kind === 'lookup-failed');
      break;
    case 'card-info':
      b.apiCardInfo(t);
      break;
    case 'payment': {
      const pan = b.pan('maestro');
      b.apiPaymentMasked(t, `${pan.slice(0, 6)}******${pan.slice(-4)}`);
      break;
    }
    case 'payment-declined':
      b.apiPaymentLedgerError(t);
      break;
    case 'acquirer-error':
      b.apiAcquirer500(t);
      break;
    case 'fraud-timeout':
      b.apiFraudTimeout(t);
      break;
    case 'kyc-rejected':
      b.apiKycBad(t);
      break;
    case 'transfer-fee':
      b.apiSoapProxyFee(t, r.uuid7(t - r.int(1, 90) * DAY));
      break;
    case 'worker':
      b.workerJob(t);
      break;
  }
}
