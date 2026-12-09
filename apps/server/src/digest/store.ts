// Сводки в памяти: одна на проект, среду и период, готовая отдаётся 10 минут всем, кто открывает ту же сводку.
// Числа сводки от зрителя не зависят: вид для роли и маска ставятся на выходе. Идущая сводка без опроса останавливается.

import type { DigestJob } from './job.ts';

/** Сколько готовая сводка отдаётся из памяти. */
export const DIGEST_TTL_MS = 10 * 60_000;
/** «Обновить» не считает заново сводку моложе этого. */
export const DIGEST_FRESH_MIN_MS = 60_000;
/** Идущая сводка без опроса дольше этого останавливается: страницу закрыли, хранилище зря не читается. */
export const DIGEST_HEARTBEAT_MS = 30_000;
/** Сводок, которые читают хранилища сразу, на весь сервер. */
export const MAX_RUNNING_DIGESTS = 3;
const SWEEP_MS = 15_000;

/** Ключ сводки: проект, среда, период. Владельца в ключе нет: сводка общая. */
export const digestKey = (project: string, env: string, period: string): string => `${project}|${env}|${period}`;

export interface DigestJobsOptions {
  now?: () => number;
  /** false — без таймера чистки, sweep() зовёт вызывающий. */
  timer?: boolean;
}

export class DigestJobs {
  readonly #now: () => number;
  readonly #byId = new Map<string, DigestJob>();
  /** Последняя сводка ключа. */
  readonly #byKey = new Map<string, DigestJob>();
  readonly #timer: ReturnType<typeof setInterval> | undefined;

  constructor(opts: DigestJobsOptions = {}) {
    this.#now = opts.now ?? Date.now;
    if (opts.timer !== false) {
      this.#timer = setInterval(() => this.sweep(), SWEEP_MS);
      this.#timer.unref();
    }
  }

  get running(): number {
    let n = 0;
    for (const j of this.#byId.values()) if (j.status === 'running') n++;
    return n;
  }

  /**
   * Сводка, которую можно отдать вместо нового подсчёта: идущая или готовая без ошибки, моложе срока, с той же версией справочника.
   * fresh — «Обновить»: готовая отдаётся, только если ей меньше минуты.
   */
  reusable(key: string, catalogVersion: number | null, fresh: boolean): DigestJob | undefined {
    this.sweep();
    const job = this.#byKey.get(key);
    if (!job) return undefined;
    if (job.status === 'running') return job;
    if (job.status !== 'done' || job.error || job.catalogVersion !== catalogVersion) return undefined;
    const age = this.#now() - (job.finishedAt ?? job.startedAt);
    return age < (fresh ? DIGEST_FRESH_MIN_MS : DIGEST_TTL_MS) ? job : undefined;
  }

  add(job: DigestJob): void {
    const prev = this.#byKey.get(job.key);
    if (prev && prev !== job && prev.status === 'running') prev.cancel();
    this.#byId.set(job.id, job);
    this.#byKey.set(job.key, job);
  }

  /** Сводка по id; poll — опрос состояния страницей. */
  get(id: string, opts: { poll?: boolean } = {}): DigestJob | undefined {
    const job = this.#byId.get(id);
    if (!job) return undefined;
    if (this.#expired(job, this.#now())) {
      this.#remove(job);
      return undefined;
    }
    if (opts.poll) job.lastPoll = this.#now();
    return job;
  }

  /** Правка среды проекта (без env — всего проекта): её сводки устарели. */
  dropScope(project: string, env?: string): void {
    for (const job of [...this.#byId.values()]) {
      if (job.spec.project === project && (env === undefined || job.spec.envId === env)) this.#remove(job);
    }
  }

  #expired(job: DigestJob, now: number): boolean {
    return job.status !== 'running' && now - (job.finishedAt ?? job.startedAt) > DIGEST_TTL_MS;
  }

  sweep(): void {
    const now = this.#now();
    for (const job of [...this.#byId.values()]) {
      if (this.#expired(job, now)) this.#remove(job);
      else if (job.status === 'running' && now - job.lastPoll > DIGEST_HEARTBEAT_MS) job.cancel();
    }
  }

  close(): void {
    if (this.#timer) clearInterval(this.#timer);
    for (const job of this.#byId.values()) if (job.status === 'running') job.cancel();
  }

  #remove(job: DigestJob): void {
    this.#byId.delete(job.id);
    if (this.#byKey.get(job.key) === job) this.#byKey.delete(job.key);
    if (job.status === 'running') job.cancel();
  }
}
