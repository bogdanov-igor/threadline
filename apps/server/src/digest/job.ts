// Задание «Сводки»: окна периода через хранилище среды, разбор профилем формата, разметка справочником, сложение обменов по методам.
// Предел нагрузки на хранилище: места хранилища (parallelFor и защитный слой), строки и время на один подсчёт.
// Непрочитанное не досчитывается: числа — то, что увидено, а доля прочитанного периода идёт рядом.

import { BackendError, type Filter, type LinesQuery, type Matcher } from '@threadline/core/backend';
import { annotateRecords, type Resolver } from '@threadline/core/catalog';
import type { EnvironmentConfig } from '@threadline/core/config';
import {
  DIGEST_PERIODS,
  DigestAggregator,
  exchangeFacts,
  planWindows,
  spreadOrder,
  type DigestLayout,
  type DigestOutcome,
  type DigestPeriod,
  type DigestRow,
  type DigestState,
  type DigestStop,
  type DigestTotals,
  type DigestWindow,
  type ExchangeFact,
} from '@threadline/core/digest';
import type { CompiledProfile, ParsedRecord } from '@threadline/core/profile';
import { buildView, markPending, NO_RESPONSE_AFTER_MS, type SearchStatus } from '@threadline/core/search';
import { withQueryTrace, type QueryTrace } from '../backends/trace.ts';
import { readEnd, readLines, type EngineDeps, type ReadResult } from '../search/engine.ts';

/** Окно читается с таким запасом с обеих сторон: ответ на отправку у края окна приходит позже его конца. */
export const EXCHANGE_MARGIN_MS = 60_000;
/** Окно берёт не больше этой доли предела строк: шумная среда даёт выборку по всему периоду, а не одно окно. */
export const WINDOW_SHARE = 16;
const MIN_WINDOW_LINES = 1000;
/** correlation_id примера: тот же вид, что принимает страница запроса. */
const CID = /^[A-Za-z0-9._:-]{1,128}$/;

export interface DigestLimits {
  maxLines: number;
  maxSeconds: number;
  /** Строк в одной странице запроса к хранилищу: search.maxLinesPerQuery. */
  maxLinesPerQuery: number;
}

/** Что считается и где. Всё проверено до создания задания. */
export interface DigestSpec {
  project: string;
  envId: string;
  env: EnvironmentConfig;
  selector: Matcher[];
  preset: DigestPeriod;
  fromMs: number;
  toMs: number;
  /** Начало сдвинуто сроком хранения логов: столько дней. */
  retentionDays: number | null;
  profile: CompiledProfile;
  /** Условие на строку: только отправки и ответы. null — читаются все строки окна. */
  filter: Filter | null;
  limits: DigestLimits;
  /** Сколько окон читается сразу: parallelFor хранилища. */
  parallel: number;
}

export interface DigestDeps extends EngineDeps {
  /** Справочник проекта или null: без него методы не названы. */
  resolver: (project: string) => Resolver | null;
}

type DigestErrorBody = NonNullable<DigestState['error']>;

function errorOf(e: unknown): DigestErrorBody {
  if (e instanceof BackendError) {
    const out: DigestErrorBody = { code: e.code };
    if (e.details) out.details = e.details;
    if (e.retryAfterSeconds !== undefined) out.retryAfterSeconds = e.retryAfterSeconds;
    return out;
  }
  return { code: 'unknown' };
}

const isCancel = (e: unknown) => e instanceof BackendError && e.code === 'cancelled';
/** Ошибки окна, после которых чтение идёт дальше: хранилище отказало именно этому окну. */
const SKIPPABLE: ReadonlySet<string> = new Set(['limit', 'too-large']);

/** Предел строк одного окна: доля общего предела, но не меньше страницы. */
export const windowLines = (maxLines: number): number => Math.max(MIN_WINDOW_LINES, Math.ceil(maxLines / WINDOW_SHARE));

export class DigestJob {
  readonly id: string;
  readonly key: string;
  readonly spec: DigestSpec;
  readonly startedAt: number;
  /** Версия справочника при подсчёте: правка справочника делает готовую сводку устаревшей. */
  readonly catalogVersion: number | null;
  finishedAt: number | null = null;
  status: SearchStatus = 'running';
  error: DigestErrorBody | null = null;
  lastPoll: number;

  readonly #deps: DigestDeps;
  readonly #resolver: Resolver | null;
  readonly #layout: DigestLayout;
  readonly #agg: DigestAggregator;
  readonly #controller = new AbortController();
  /** Чтения этапа: прерываются остановкой, пределом времени и ошибкой хранилища. */
  readonly #reads = new AbortController();
  readonly #covered: number[];
  #linesLeft: number;
  #linesRead = 0;
  #windowsRead = 0;
  #windowsDone = 0;
  #windowsSkipped = 0;
  #timeUp = false;
  #failure: unknown = null;
  #stoppedBy: DigestStop | null = null;
  #version = 0;
  #result: { version: number; rows: DigestRow[]; totals: DigestTotals } | null = null;
  #done: Promise<void> = Promise.resolve();

  constructor(id: string, key: string, spec: DigestSpec, deps: DigestDeps) {
    this.id = id;
    this.key = key;
    this.spec = spec;
    this.#deps = deps;
    this.startedAt = deps.now();
    this.lastPoll = this.startedAt;
    this.#resolver = deps.resolver(spec.project);
    this.catalogVersion = this.#resolver?.version ?? null;
    this.#layout = planWindows(spec.fromMs, spec.toMs, DIGEST_PERIODS[spec.preset]);
    this.#agg = new DigestAggregator(this.#layout.buckets.length);
    this.#covered = this.#layout.buckets.map(() => 0);
    this.#linesLeft = spec.limits.maxLines;
  }

  get trace(): QueryTrace {
    return { search: this.id, project: this.spec.project, env: this.spec.envId };
  }

  /** Завершение задания, в том числе остановкой. Не отклоняется. */
  get done(): Promise<void> {
    return this.#done;
  }

  start(): Promise<void> {
    this.#done = withQueryTrace(this.trace, () => this.#run()).catch((e: unknown) => {
      // Непредвиденная ошибка кода: в журнал только тип, текст может содержать строки логов.
      this.#deps.warn(`сводка ${this.id} прервана ошибкой ${e instanceof Error ? e.name : typeof e}`);
      if (this.status === 'running') {
        this.error = { code: 'unknown' };
        this.#finish('failed');
      }
    });
    return this.#done;
  }

  /** Остановка: прочитанное остаётся, сводка помечена остановленной и повторно не отдаётся. */
  cancel(): void {
    if (this.status === 'running') {
      this.#stoppedBy = 'cancelled';
      this.#finish('cancelled');
    }
    this.#controller.abort();
    this.#reads.abort();
  }

  #finish(status: SearchStatus): void {
    this.status = status;
    this.finishedAt = this.#deps.now();
  }

  async #run(): Promise<void> {
    const { windows } = this.#layout;
    const order = spreadOrder(windows.length);
    const timer = setTimeout(() => {
      this.#timeUp = true;
      this.#reads.abort();
    }, this.spec.limits.maxSeconds * 1000);
    timer.unref?.();
    const signal = AbortSignal.any([this.#controller.signal, this.#reads.signal]);
    const perWindow = windowLines(this.spec.limits.maxLines);
    let next = 0;
    const halted = () => this.status !== 'running' || this.#timeUp || this.#failure !== null;
    const worker = async () => {
      while (next < order.length && !halted()) {
        // Предел строк делится по окнам заранее: идущие сразу чтения вместе его не превысят, остаток возвращается.
        const cap = Math.min(perWindow, this.#linesLeft);
        if (cap <= 0) return;
        const w = windows[order[next++]!]!;
        this.#linesLeft -= cap;
        const q = this.#query(w);
        let read: ReadResult;
        try {
          read = await readLines(this.#deps, this.spec.env, q, cap, signal);
        } catch (e) {
          this.#linesLeft += cap;
          if (signal.aborted || isCancel(e)) return;
          // Предел самого хранилища на одно окно: окно пропускается, остальные читаются. Доля прочитанного это покажет.
          if (e instanceof BackendError && SKIPPABLE.has(e.code)) {
            this.#windowsSkipped++;
            this.#windowsDone++;
            continue;
          }
          this.#failure ??= e;
          this.#reads.abort();
          return;
        }
        this.#linesLeft += cap - read.lines.length;
        if (this.status !== 'running') return;
        this.#take(w, q.range.toMs, read);
        this.#windowsDone++;
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.max(1, Math.min(this.spec.parallel, order.length)) }, worker));
    } finally {
      clearTimeout(timer);
    }
    if (this.status !== 'running') return;
    const share = this.#share();
    if (this.#failure !== null) {
      this.error = errorOf(this.#failure);
      this.#stoppedBy = 'error';
    } else if (this.#timeUp && share < 1) this.#stoppedBy = 'time';
    // Окна кончились раньше периода или оборваны пределом окна: в обоих случаях не уместилось в предел строк.
    else if (share < 1) this.#stoppedBy = 'lines';
    this.#finish(this.error ? 'failed' : 'done');
  }

  #query(w: DigestWindow): LinesQuery {
    const { spec } = this;
    return {
      selector: spec.selector,
      filters: spec.filter ? [spec.filter] : [],
      range: { fromMs: w.fromMs - EXCHANGE_MARGIN_MS, toMs: Math.min(w.toMs + EXCHANGE_MARGIN_MS, this.#deps.now()) },
      limit: spec.limits.maxLinesPerQuery,
      direction: 'forward',
    };
  }

  /**
   * Обмены окна в сводку. Обмен относится к окну по времени начала; запас окна нужен только для пар у краёв. Оборванное пределом окно
   * считается до места обрыва без запаса: отправки у обрыва могли не дождаться своих ответов. Прочитанная часть окна идёт в долю периода.
   */
  #take(w: DigestWindow, readToMs: number, read: ReadResult): void {
    const now = this.#deps.now();
    const readEndMs = readEnd(read.lines, read.truncated, readToMs);
    const countEnd = read.truncated ? Math.max(w.fromMs, Math.min(w.toMs, readEndMs - EXCHANGE_MARGIN_MS)) : w.toMs;
    // Последнее окно периода включает свой конец: обмен ровно в момент «сейчас» не теряется.
    const closed = !read.truncated && w.toMs === this.spec.toMs;
    const live = !read.truncated && readToMs >= now - NO_RESPONSE_AFTER_MS;
    const inWindow = (t: number) => t >= w.fromMs && (t < countEnd || (closed && t === countEnd));

    const groups = new Map<string, ParsedRecord[]>();
    for (const l of read.lines) {
      const rec = this.spec.profile.parse(l);
      // Только отправки и ответы: вход и записи приложения сводку не меняют, а с ними ответ на вход считался бы обменом не всегда.
      if (rec.kind !== 'send' && rec.kind !== 'response') continue;
      const key = rec.correlationId ?? (rec.requestId ? `\u0000${rec.requestId}` : null);
      if (key === null) continue;
      const g = groups.get(key);
      if (g) g.push(rec);
      else groups.set(key, [rec]);
    }

    for (const [key, records] of groups) {
      // Записи окна считаются полными и у оборванного окна: обмены считаются только до места обрыва без запаса, у отправки там было
      // больше 30 секунд на ответ.
      const view = annotateRecords(markPending(buildView(records, { withOffsets: false }), { readEndMs, incomplete: false }), this.#resolver);
      let example: { correlationId: string; fromMs: number; toMs: number } | null | undefined;
      for (const f of exchangeFacts(view, { live })) {
        if (f.outcome === null || !inWindow(f.atMs)) continue;
        // Обмен без хоста и без системы назвать нечем: это ответ на вход приложения, а не обмен с системой.
        if (f.system === null && f.host === null) continue;
        if (example === undefined) {
          const times = records.map((r) => r.timeMs);
          example = CID.test(key) ? { correlationId: key, fromMs: Math.floor(Math.min(...times)), toMs: Math.ceil(Math.max(...times)) } : null;
        }
        this.#agg.add(f as ExchangeFact & { outcome: DigestOutcome }, w.bucket, example);
      }
    }
    this.#covered[w.bucket]! += countEnd - w.fromMs;
    this.#linesRead += read.lines.length;
    this.#windowsRead++;
    this.#version++;
  }

  #share(): number {
    const span = this.spec.toMs - this.spec.fromMs;
    if (span <= 0) return 1;
    return Math.min(1, this.#covered.reduce((n, x) => n + x, 0) / span);
  }

  #rows(): { rows: DigestRow[]; totals: DigestTotals } {
    if (this.#result?.version !== this.#version) this.#result = { version: this.#version, ...this.#agg.result() };
    return this.#result;
  }

  state(): DigestState {
    const { rows, totals } = this.#rows();
    const { buckets, windows } = this.#layout;
    return {
      id: this.id,
      status: this.status,
      period: { preset: this.spec.preset, fromMs: this.spec.fromMs, toMs: this.spec.toMs, bucketMs: DIGEST_PERIODS[this.spec.preset].bucketMs, retentionDays: this.spec.retentionDays },
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      progress: { windowsDone: this.#windowsDone, windowsTotal: windows.length },
      coverage: {
        linesRead: this.#linesRead,
        share: this.#share(),
        buckets: buckets.map((b, i) => (b.toMs > b.fromMs ? Math.min(1, this.#covered[i]! / (b.toMs - b.fromMs)) : 1)),
        windowsRead: this.#windowsRead,
        windowsTotal: windows.length,
        windowsSkipped: this.#windowsSkipped,
        stoppedBy: this.#stoppedBy,
        filtered: this.spec.filter !== null,
        limits: { maxLines: this.spec.limits.maxLines, maxSeconds: this.spec.limits.maxSeconds },
      },
      catalog: this.#resolver !== null,
      totals,
      rows,
      error: this.error && { ...this.error },
    };
  }
}
