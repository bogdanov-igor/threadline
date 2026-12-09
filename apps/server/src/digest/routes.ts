// API «Сводки»: запуск или готовая сводка по проекту, среде и периоду, опрос состояния.
// Ответ маскируется на выходе, для Бизнеса собирается заново из разрешённых полей.

import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply } from 'fastify';
import { environmentSelector, type EnvironmentConfig } from '@threadline/core/config';
import type { Resolver } from '@threadline/core/catalog';
import { DIGEST_PERIODS, exchangeFilter, isDigestPeriod, type DigestCreated, type DigestPeriod, type DigestRequestBody, type DigestState } from '@threadline/core/digest';
import { businessDigest } from '@threadline/core/digest/business';
import { profileSource, type CompiledProfile } from '@threadline/core/profile';
import { maskDeep, maskKindsEnvelope, type CompiledMasking } from '@threadline/core/search';
import { isBusiness } from '../auth/access.ts';
import type { Backends } from '../backends/registry.ts';
import { missingSecret, type ResolvedConfig } from '../config/load.ts';
import type { EnvParams, ErrorCode, ErrorExtra } from '../search/routes.ts';
import { DigestJob, type DigestDeps, type DigestSpec } from './job.ts';
import { digestKey, MAX_RUNNING_DIGESTS, type DigestJobs } from './store.ts';

const DAY = 24 * 60 * 60_000;
const JOB_ID = /^[A-Za-z0-9-]{1,64}$/;
/** Через сколько секунд повторить, когда сводок уже идёт много. */
const BUSY_RETRY_SECONDS = 30;

export interface DigestRoutesContext {
  config: ResolvedConfig;
  profiles: ReadonlyMap<string, CompiledProfile>;
  backends: Backends;
  digests: DigestJobs;
  now: () => number;
  fail: (reply: FastifyReply, code: ErrorCode, extra?: ErrorExtra) => FastifyReply;
  resolveEnv: (params: EnvParams, reply: FastifyReply) => EnvironmentConfig | undefined;
  /** Справочник проекта: названия систем, методов и правил. null — справочник выключен. */
  catalog: { resolver(project: string): Resolver | null };
  /** Настройка маскирования проекта. */
  masking: (project: string) => CompiledMasking;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseDigestBody(b: unknown): { ok: true; body: DigestRequestBody } | { ok: false; details: string } {
  if (!isObj(b)) return { ok: false, details: 'тело запроса: нужен объект JSON' };
  if (!isDigestPeriod(b.period)) return { ok: false, details: 'period: 24h, 7d или 30d' };
  if (b.fresh !== undefined && typeof b.fresh !== 'boolean') return { ok: false, details: 'fresh: true или false' };
  return { ok: true, body: { period: b.period, ...(b.fresh !== undefined ? { fresh: b.fresh } : {}) } };
}

/** Период сводки до now. Начало не раньше срока хранения логов: тогда retentionDays — срок, иначе null. */
export function digestPeriod(preset: DigestPeriod, nowMs: number, retentionDays: number): { fromMs: number; toMs: number; retentionDays: number | null } {
  const want = nowMs - DIGEST_PERIODS[preset].ms;
  const oldest = nowMs - retentionDays * DAY;
  return want >= oldest ? { fromMs: want, toMs: nowMs, retentionDays: null } : { fromMs: oldest, toMs: nowMs, retentionDays };
}

/** Маска на выходе: базовая, затем строгий проход видов. correlation_id примеров остаются как есть. При сбое — без строк. */
export function maskDigest(state: DigestState, masking: CompiledMasking, log: Pick<FastifyBaseLogger, 'error'>): DigestState {
  const keep = new Set(state.rows.flatMap((r) => r.examples.map((x) => x.correlationId)));
  try {
    return maskKindsEnvelope(maskDeep(state, keep), masking.strict, keep);
  } catch (e) {
    log.error(`маскирование сводки не удалось: ${e instanceof Error ? e.name : typeof e}`);
    return { ...state, rows: [] };
  }
}

export function registerDigestRoutes(app: FastifyInstance, ctx: DigestRoutesContext): void {
  const { config, backends, digests, fail } = ctx;
  const deps: DigestDeps = { backends, now: ctx.now, warn: (m) => app.log.warn(m), resolver: (p) => ctx.catalog.resolver(p) };

  app.post<{ Params: EnvParams }>('/api/projects/:project/envs/:env/digest', { config: { access: 'view' } }, async (req, reply) => {
    const env = ctx.resolveEnv(req.params, reply);
    if (!env) return reply;
    const parsed = parseDigestBody(req.body);
    if (!parsed.ok) return fail(reply, 'bad-request', { details: parsed.details });
    // Среда стендов — это много сред: сводка считается по одной среде без стендов.
    if (env.kind === 'pr-stands') return fail(reply, 'bad-request', { details: 'у среды стендов сводки нет: она считается по среде без стендов' });
    const selector = environmentSelector(env, undefined);
    if (!selector.ok) return fail(reply, 'bad-request', { details: selector.reason });
    const missing = missingSecret(backends.slotFor(env).cfg);
    if (missing) return fail(reply, 'not-configured', { details: `не задана переменная окружения ${missing}` });

    const { project: projectId, env: envId } = req.params;
    const project = config.config.projects[projectId]!;
    const { period, fresh } = parsed.body;
    const key = digestKey(projectId, envId, period);
    const ready = digests.reusable(key, ctx.catalog.resolver(projectId)?.version ?? null, fresh === true);
    if (ready) return { id: ready.id, cached: true } satisfies DigestCreated;
    if (digests.running >= MAX_RUNNING_DIGESTS) {
      return fail(reply, 'busy', { details: `сводок уже считается ${MAX_RUNNING_DIGESTS}, повторите через минуту`, retryAfterSeconds: BUSY_RETRY_SECONDS });
    }

    const profile = ctx.profiles.get(projectId);
    if (!profile) throw new Error(`нет профиля формата у проекта ${projectId}`);
    const source = profileSource(project.format, config.config.formats);
    const limits = config.config.summary;
    const spec: DigestSpec = {
      project: projectId,
      envId,
      env,
      selector: selector.selector,
      preset: period,
      ...digestPeriod(period, ctx.now(), project.retentionDays),
      profile,
      filter: source ? exchangeFilter(source) : null,
      limits: { maxLines: limits.maxLines, maxSeconds: limits.maxSeconds, maxLinesPerQuery: config.config.search.maxLinesPerQuery },
      parallel: backends.parallelFor(env),
    };
    const job = new DigestJob(randomUUID(), key, spec, deps);
    digests.add(job);
    void job.start();
    return { id: job.id, cached: false } satisfies DigestCreated;
  });

  app.get<{ Params: { id: string } }>('/api/digests/:id', { config: { access: 'view' }, logLevel: 'warn' }, async (req, reply) => {
    const job = JOB_ID.test(req.params.id) ? digests.get(req.params.id, { poll: true }) : undefined;
    if (!job) return fail(reply, 'search-expired');
    const masked = maskDigest(job.state(), ctx.masking(job.spec.project), app.log);
    return isBusiness(req) ? businessDigest(masked) : masked;
  });
}
