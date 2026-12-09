// «Сводка» среды: какой метод какой системы сколько раз не удался за период. Типы API, общие для сервера и интерфейса.
// Сводка считает обмены с системами (отправка и её ответ), а не запросы целиком: у одного запроса бывает несколько обменов.

import type { CatalogOutcomeKind, SearchStatus } from '../search/api.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type DigestPeriod = '24h' | '7d' | '30d';

export interface DigestPeriodPlan {
  /** Длина периода. */
  ms: number;
  /** Точка линии хода: час у суток, сутки у недели и месяца. */
  bucketMs: number;
  /** Период читается окнами этой длины. Делит bucketMs без остатка: окно целиком лежит в одной точке. */
  windowMs: number;
}

/** Окна такой длины, чтобы период укладывался в 84–120 окон: столько запросов к хранилищу, если в окне мало строк. */
export const DIGEST_PERIODS: Readonly<Record<DigestPeriod, DigestPeriodPlan>> = {
  '24h': { ms: DAY, bucketMs: HOUR, windowMs: 15 * MINUTE },
  '7d': { ms: 7 * DAY, bucketMs: DAY, windowMs: 2 * HOUR },
  '30d': { ms: 30 * DAY, bucketMs: DAY, windowMs: 6 * HOUR },
};

export const DIGEST_PERIOD_LIST: readonly DigestPeriod[] = ['24h', '7d', '30d'];
export const DEFAULT_DIGEST_PERIOD: DigestPeriod = '7d';

export const isDigestPeriod = (v: unknown): v is DigestPeriod => typeof v === 'string' && Object.hasOwn(DIGEST_PERIODS, v);

/**
 * Итог обмена. Вид ignore справочника («не ошибка») считается успехом. Новый вид итога справочника попадает сюда сам:
 * данные — счётчики по видам, а не пара «успех — сбой».
 */
export type DigestOutcome = Exclude<CatalogOutcomeKind, 'ignore'>;

/** Виды итога в порядке показа. */
export const DIGEST_OUTCOMES: readonly DigestOutcome[] = ['success', 'error', 'decline', 'pending'];

/** Виды итога, которые таблица считает сбоем. */
export const DIGEST_FAILURES: ReadonlySet<DigestOutcome> = new Set<DigestOutcome>(['error']);

/** Счётчики по видам итога. Нет ключа — ноль. */
export type DigestCounts = Partial<Record<DigestOutcome, number>>;

/**
 * Причина сбоя. rule — правило ошибки или итога справочника, title — его заголовок; http — HTTP-статус без правила;
 * code — код ошибки из ответа без правила; no-response — ответа нет; other — признак ошибки без правила и без кода.
 */
export type DigestErrorKind = 'rule' | 'http' | 'code' | 'no-response' | 'other';

export interface DigestError {
  kind: DigestErrorKind;
  title: string | null;
  http: number | null;
  code: string | null;
  count: number;
}

/** Пример запроса: ссылка на страницу запроса. Границы — записи запроса в прочитанном окне. */
export interface DigestExample {
  correlationId: string;
  fromMs: number;
  toMs: number;
  outcome: DigestOutcome;
}

/** Строка таблицы: метод системы из справочника или все методы не из справочника на одном хосте. */
export interface DigestRow {
  /** m:<id метода> или h:<ключ системы>|<хост>. */
  key: string;
  system: { key: string; name: string } | null;
  method: { id: number; name: string } | null;
  /** host:port обмена, у метода — самый частый. У Бизнеса — null. */
  host: string | null;
  /** Обменов увидено. */
  total: number;
  counts: DigestCounts;
  /** Обменов с итогом из DIGEST_FAILURES. */
  failures: number;
  /** Счётчики по точкам линии хода, от начала периода. */
  trend: DigestCounts[];
  /** Частые причины сбоя, по убыванию. */
  errors: DigestError[];
  /** До трёх запросов: сначала со сбоем, свежие первыми. */
  examples: DigestExample[];
}

export type DigestStop = 'lines' | 'time' | 'error' | 'cancelled';

/** Сколько периода прочитано. Сводка не досчитывает непрочитанное: числа — то, что увидено. */
export interface DigestCoverage {
  linesRead: number;
  /** Прочитанная доля периода, от 0 до 1. */
  share: number;
  /** Прочитанная доля каждой точки линии хода. */
  buckets: number[];
  windowsRead: number;
  windowsTotal: number;
  /** Окна, которые хранилище не отдало своим пределом (слишком много строк или данных в окне): они пропущены, чтение шло дальше. */
  windowsSkipped: number;
  /** Что остановило чтение раньше конца периода; null — период прочитан. */
  stoppedBy: DigestStop | null;
  /** Читались только строки отправок и ответов: условие на строку выведено из формата записей. */
  filtered: boolean;
  limits: { maxLines: number; maxSeconds: number };
}

export interface DigestTotals {
  total: number;
  counts: DigestCounts;
  failures: number;
  /** Систем и строк таблицы всего, до обрезки до MAX_DIGEST_ROWS. */
  systems: number;
  rows: number;
}

/** Строк таблицы в ответе. */
export const MAX_DIGEST_ROWS = 200;

export interface DigestState {
  id: string;
  status: SearchStatus;
  period: {
    preset: DigestPeriod;
    fromMs: number;
    toMs: number;
    bucketMs: number;
    /** Начало сдвинуто сроком хранения логов проекта; null — период целиком. */
    retentionDays: number | null;
  };
  startedAt: number;
  finishedAt: number | null;
  progress: { windowsDone: number; windowsTotal: number };
  coverage: DigestCoverage;
  /** Справочник был при подсчёте. Без него методы не названы, строки — по хостам. */
  catalog: boolean;
  totals: DigestTotals;
  rows: DigestRow[];
  error: { code: string; details?: string; retryAfterSeconds?: number } | null;
}

/** POST /api/projects/:p/envs/:e/digest. fresh — «Обновить»: не брать готовую сводку старше минуты. */
export interface DigestRequestBody {
  period: DigestPeriod;
  fresh?: boolean;
}

export interface DigestCreated {
  id: string;
  cached: boolean;
}

export const failuresOf = (counts: DigestCounts): number => {
  let n = 0;
  for (const k of DIGEST_FAILURES) n += counts[k] ?? 0;
  return n;
};
