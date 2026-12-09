// «Сводка» на настоящем сервере, имитации и справочнике демо-проекта: счёт по методам, пределы строк и времени, места хранилища,
// повтор из памяти 10 минут, роли и маска на выходе.
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Role } from '@threadline/core/access';
import { BackendError } from '@threadline/core/backend';
import type { DigestCreated, DigestRow, DigestState } from '@threadline/core/digest';
import { exchangeFilter } from '@threadline/core/digest';
import { BUILTIN_PROFILE, builtinProfile } from '@threadline/core/profile';
import { buildApp } from '../src/app.ts';
import { MockBackend } from '../src/backends/mock/index.ts';
import { Backends } from '../src/backends/registry.ts';
import type { CatalogService } from '../src/catalog/service.ts';
import { loadConfig, type ResolvedConfig } from '../src/config/load.ts';
import { DigestJob, EXCHANGE_MARGIN_MS } from '../src/digest/job.ts';
import { DIGEST_TTL_MS, DigestJobs } from '../src/digest/store.ts';
import { service } from './catalog/fixture.ts';

const ANCHOR = Date.UTC(2026, 10, 2, 9, 0, 0);
const MIN = 60_000;

const YAML = (summary = '') => `
auth: off
defaults: { project: pay, environment: demo }
${summary}
backends:
  demo: { type: mock, maxConcurrent: 3 }
  broken: { type: mock, fail: unauthorized }
projects:
  pay:
    name: Demo Pay
    retentionDays: 30
    environments:
      demo: { name: Демо, backend: demo, selector: [{ label: namespace, op: '=', value: pay }] }
      broken: { name: Сбой, backend: broken, selector: [{ label: namespace, op: '=', value: pay }] }
      pr: { name: Стенды, kind: pr-stands, backend: demo, stand: { label: namespace, template: 'pay-pr-{number}' } }
`;

interface Rig {
  app: FastifyInstance;
  svc: CatalogService;
  clock: { t: number };
  calls: { lines: number; inFlight: number; maxInFlight: number };
  config: ResolvedConfig;
}

async function rig(summary = ''): Promise<Rig> {
  const dir = await mkdtemp(join(tmpdir(), 'threadline-digest-'));
  await writeFile(join(dir, 'threadline.yaml'), YAML(summary));
  await mkdir(join(dir, 'catalog'));
  // Справочник демо-проекта: названия систем, методов и правил — те же, что видит демо.
  await writeFile(join(dir, 'catalog', 'pay.yaml'), await readFile(new URL('../../../config/catalog/pay.yaml', import.meta.url), 'utf8'));
  const config = await loadConfig({ path: join(dir, 'threadline.yaml'), env: {} });
  const svc = service(config, 'pglite://memory');
  await svc.start();
  const calls = { lines: 0, inFlight: 0, maxInFlight: 0 };
  const backends = new Backends(config, {
    createAdapter: (_id, cfg) => {
      const mock = new MockBackend(cfg as never, { anchorMs: ANCHOR });
      const lines = mock.queryLines.bind(mock);
      mock.queryLines = async (q, s) => {
        calls.lines++;
        calls.inFlight++;
        calls.maxInFlight = Math.max(calls.maxInFlight, calls.inFlight);
        try {
          // Ответ не сразу: идущие одновременно чтения пересекаются, и предел мест виден.
          await new Promise((res) => setTimeout(res, 2));
          return await lines(q, s);
        } finally {
          calls.inFlight--;
        }
      };
      return mock;
    },
  });
  const clock = { t: ANCHOR + 1000 };
  const app = await buildApp({
    config,
    backends,
    now: () => clock.t,
    catalog: svc,
    testViewer: (req) => ({ owner: 'one-person', role: (req.headers['x-test-role'] as Role | undefined) ?? null, name: null }),
  });
  return { app, svc, clock, calls, config };
}

const as = (role: Role) => ({ 'x-test-role': role });

async function start(r: Rig, period: string, role: Role = 'admin', extra: Record<string, unknown> = {}, env = 'demo'): Promise<DigestCreated> {
  const res = await r.app.inject({ method: 'POST', url: `/api/projects/pay/envs/${env}/digest`, headers: as(role), payload: { period, ...extra } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as DigestCreated;
}

async function finish(r: Rig, id: string, role: Role = 'admin'): Promise<DigestState> {
  for (let i = 0; i < 4000; i++) {
    const res = await r.app.inject({ url: `/api/digests/${id}`, headers: as(role) });
    expect(res.statusCode, res.body).toBe(200);
    const s = res.json() as DigestState;
    if (s.status !== 'running') return s;
    await new Promise((res) => setTimeout(res, 5));
  }
  throw new Error('сводка не завершилась');
}

const rowOf = (s: DigestState, system: string, method: string | null): DigestRow | undefined => s.rows.find((r) => r.system?.name === system && (method === null ? r.method === null : r.method?.name === method));

describe('сводка демо-среды', () => {
  let r: Rig;
  let day: DigestState;

  beforeAll(async () => {
    r = await rig();
    day = await finish(r, (await start(r, '24h')).id);
  }, 60_000);

  afterAll(async () => {
    await r.app.close();
    await r.svc.close();
  });

  it('сутки прочитаны целиком, только строки отправок и ответов', () => {
    expect(day.status).toBe('done');
    expect(day.catalog).toBe(true);
    expect(day.coverage).toMatchObject({ share: 1, stoppedBy: null, filtered: true, windowsRead: 96, windowsTotal: 96, limits: { maxLines: 200_000, maxSeconds: 120 } });
    expect(day.coverage.buckets).toHaveLength(24);
    expect(day.coverage.buckets.every((b) => b === 1)).toBe(true);
    expect(day.period).toMatchObject({ preset: '24h', toMs: ANCHOR + 1000, fromMs: ANCHOR + 1000 - 24 * 60 * MIN, retentionDays: null });
  });

  it('методы систем из справочника, сбои с заголовками правил, отказы отдельно, «ответа нет» у проверки мошенничества', () => {
    const card = rowOf(day, 'Card processor', 'Card number by token')!;
    expect(card.failures).toBeGreaterThan(0);
    expect(card.total).toBeGreaterThan(card.failures);
    expect(card.errors[0]).toMatchObject({ kind: 'rule', title: 'Card not found at the processor' });
    expect(card.host).toBe('processor.pay.example:8443');
    const acquirer = rowOf(day, 'Partner acquirer', 'Acquirer payment')!;
    expect(acquirer.errors[0]).toMatchObject({ kind: 'rule', title: 'Acquirer could not process the payment' });
    const fraud = rowOf(day, 'Fraud check', 'Risk assessment')!;
    expect(fraud.counts.error).toBeGreaterThan(0);
    expect(fraud.errors.map((e) => e.kind)).toContain('no-response');
    // «Not enough money» в демо — отказ: он в счётчике отказов, а не среди сбоев и их причин.
    const ledger = rowOf(day, 'Payment core', 'Payment charge')!;
    expect(ledger.counts.decline).toBeGreaterThan(0);
    expect(ledger.errors.map((e) => e.title)).not.toContain("Not enough money in the customer's account");
    // Порядок — по сбоям.
    const failures = day.rows.map((x) => x.failures);
    expect(failures).toEqual([...failures].sort((a, b) => b - a));
    expect(day.totals.total).toBe(day.rows.reduce((n, x) => n + x.total, 0));
    expect(day.totals.failures).toBe(day.rows.reduce((n, x) => n + x.failures, 0));
  });

  it('методы не из справочника — одной строкой на хост системы', () => {
    const unknown = day.rows.filter((x) => x.method === null);
    expect(unknown.length).toBeGreaterThan(0);
    for (const x of unknown) expect(x.key).toBe(`h:${x.system?.key ?? ''}|${x.host ?? ''}`);
    // Синхронизация карт ходит к системам путями, которых в справочнике нет; у проверки мошенничества они не удаются.
    expect(unknown.some((x) => x.system?.key === 'fraud' && x.failures > 0)).toBe(true);
    expect(unknown.some((x) => x.system?.key === 'ledger' && x.host === 'ledger.pay.example:8080')).toBe(true);
  });

  it('примеры — запросы со сбоем, ссылка открывает страницу запроса', async () => {
    const card = rowOf(day, 'Card processor', 'Card number by token')!;
    expect(card.examples.length).toBeGreaterThan(0);
    const ex = card.examples[0]!;
    expect(ex.outcome).toBe('error');
    const res = await r.app.inject({ url: `/api/projects/pay/envs/demo/requests/${ex.correlationId}?from=${ex.fromMs}&to=${ex.toMs}`, headers: as('support') });
    expect(res.statusCode, res.body).toBe(200);
  });

  it('готовая сводка отдаётся из памяти 10 минут всем ролям; «Обновить» моложе минуты — тоже; позже — новый подсчёт', async () => {
    const again = await start(r, '24h', 'business');
    expect(again).toEqual({ id: day.id, cached: true });
    expect((await start(r, '24h', 'admin', { fresh: true })).cached).toBe(true);
    r.clock.t += 2 * MIN;
    const refreshed = await start(r, '24h', 'admin', { fresh: true });
    expect(refreshed.cached).toBe(false);
    await finish(r, refreshed.id);
    r.clock.t += DIGEST_TTL_MS + MIN;
    const late = await start(r, '24h');
    expect(late.cached).toBe(false);
    expect(late.id).not.toBe(refreshed.id);
    await finish(r, late.id);
  });

  it('месяц: фон старше суток виден по дням, сбой партнёра — всплеском в свои дни', async () => {
    const month = await finish(r, (await start(r, '30d')).id);
    expect(month.status).toBe('done');
    expect(month.coverage.share).toBe(1);
    expect(month.coverage.buckets).toHaveLength(30);
    const acquirer = rowOf(month, 'Partner acquirer', 'Acquirer payment')!;
    const perDay = acquirer.trend.map((p) => p.error ?? 0);
    expect(perDay.filter((n) => n > 0).length).toBeGreaterThan(5);
    const peak = perDay.indexOf(Math.max(...perDay));
    // Сбой эквайера в демо-наборе — 9 и 10 суток до последних суток набора.
    expect([18, 19, 20]).toContain(peak);
    expect(month.totals.total).toBeGreaterThan(day.totals.total * 10);
  }, 60_000);

  it('места хранилища: окна читаются не больше, чем позволяет хранилище, одно место остаётся другим', () => {
    expect(r.calls.maxInFlight).toBeGreaterThan(1);
    expect(r.calls.maxInFlight).toBeLessThanOrEqual(2);
  });

  it('среда стендов и неизвестный период — отказ без чтения хранилища', async () => {
    const before = r.calls.lines;
    const pr = await r.app.inject({ method: 'POST', url: '/api/projects/pay/envs/pr/digest', headers: as('admin'), payload: { period: '7d' } });
    expect(pr.statusCode).toBe(400);
    const bad = await r.app.inject({ method: 'POST', url: '/api/projects/pay/envs/demo/digest', headers: as('admin'), payload: { period: '90d' } });
    expect(bad.statusCode).toBe(400);
    expect(r.calls.lines).toBe(before);
  });

  it('ошибка хранилища: сводка с ошибкой, без строк, в память на 10 минут не идёт', async () => {
    const first = await start(r, '24h', 'admin', {}, 'broken');
    const s = await finish(r, first.id);
    expect(s.status).toBe('failed');
    expect(s.error?.code).toBe('unauthorized');
    expect(s.coverage.stoppedBy).toBe('error');
    expect((await start(r, '24h', 'admin', {}, 'broken')).cached).toBe(false);
  });

  it('неизвестная сводка — search-expired', async () => {
    const res = await r.app.inject({ url: '/api/digests/no-such-digest', headers: as('admin') });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'search-expired' } });
  });
});

describe('фон имитации старше суток', () => {
  const cfg = { type: 'mock' as const, dataset: 'pay' as const, latencyMs: 0, maxConcurrent: 4, queueTimeoutSeconds: 10, timeoutSeconds: 30 };
  const sel = [{ label: 'namespace', op: '=' as const, value: 'pay' }];
  const read = (m: MockBackend, fromMs: number, toMs: number) => m.queryLines({ selector: sel, filters: [], range: { fromMs, toMs }, limit: 100_000, direction: 'forward' }, AbortSignal.timeout(5000));

  it('поиск за сутки фона не видит: строки те же, что без фона', async () => {
    const day = await read(new MockBackend(cfg, { anchorMs: ANCHOR }), ANCHOR - 24 * 60 * MIN, ANCHOR);
    const plain = await read(new MockBackend(cfg, { anchorMs: ANCHOR, history: false }), ANCHOR - 24 * 60 * MIN, ANCHOR);
    expect(day).toEqual(plain);
  });

  it('фон: 29 суток до последних суток, по времени, одинаковый при каждом запуске', async () => {
    const a = await read(new MockBackend(cfg, { anchorMs: ANCHOR }), ANCHOR - 31 * 24 * 60 * MIN, ANCHOR - 24 * 60 * MIN - 1);
    const b = await read(new MockBackend(cfg, { anchorMs: ANCHOR }), ANCHOR - 31 * 24 * 60 * MIN, ANCHOR - 24 * 60 * MIN - 1);
    expect(a.length).toBeGreaterThan(10_000);
    expect(a).toEqual(b);
    const times = a.map((l) => BigInt(l.tsNs));
    expect(times.every((t, i) => i === 0 || t >= times[i - 1]!)).toBe(true);
    expect(Number(times[0]! / 1_000_000n)).toBeGreaterThan(ANCHOR - 30 * 24 * 60 * MIN);
    expect(Number(times.at(-1)! / 1_000_000n)).toBeLessThan(ANCHOR - 24 * 60 * MIN);
    expect(await read(new MockBackend(cfg, { anchorMs: ANCHOR, history: false }), ANCHOR - 31 * 24 * 60 * MIN, ANCHOR - 24 * 60 * MIN - 1)).toEqual([]);
  });
});

describe('роли', () => {
  let r: Rig;
  let admin: DigestState;
  let business: DigestState;
  let support: DigestState;

  beforeAll(async () => {
    r = await rig();
    const { id } = await start(r, '24h', 'support');
    admin = await finish(r, id, 'admin');
    support = await finish(r, id, 'support');
    business = await finish(r, id, 'business');
  }, 60_000);

  afterAll(async () => {
    await r.app.close();
    await r.svc.close();
  });

  it('поддержка и выше видят хосты и HTTP-статусы', () => {
    expect(support.rows.some((x) => x.host !== null)).toBe(true);
    expect(JSON.stringify(admin)).toBe(JSON.stringify(support));
  });

  it('Бизнес: названия и числа, без хостов, статусов, кодов и текста из ответов', () => {
    const text = JSON.stringify(business);
    expect(text).not.toMatch(/pay\.example|acquirer\.example|"http":\d|"code":"[^"]/);
    expect(business.rows.every((x) => x.host === null)).toBe(true);
    for (const x of business.rows) for (const e of x.errors) expect(e.kind === 'rule' ? typeof e.title : e.title).toBe(e.kind === 'rule' ? 'string' : null);
    expect(business.totals.total).toBe(admin.totals.total);
    expect(business.totals.failures).toBe(admin.totals.failures);
    expect(business.rows.find((x) => x.method?.name === 'Card number by token')?.errors[0]?.title).toBe('Card not found at the processor');
  });

  it('без роли — отказ таблицы доступа, сводка не запускается', async () => {
    const res = await r.app.inject({ method: 'POST', url: '/api/projects/pay/envs/demo/digest', payload: { period: '24h' } });
    expect(res.statusCode).toBe(403);
    const poll = await r.app.inject({ url: `/api/digests/${admin.id}` });
    expect(poll.statusCode).toBe(403);
  });
});

describe('пределы', () => {
  it('предел строк: прочитано не больше предела, выборка по всему периоду, честная доля', async () => {
    const r = await rig('summary: { maxLines: 1000 }');
    try {
      const s = await finish(r, (await start(r, '30d')).id);
      expect(s.status).toBe('done');
      expect(s.coverage.linesRead).toBeLessThanOrEqual(1000);
      expect(s.coverage.linesRead).toBeGreaterThan(0);
      expect(s.coverage.stoppedBy).toBe('lines');
      expect(s.coverage.share).toBeGreaterThan(0);
      expect(s.coverage.share).toBeLessThan(1);
      expect(s.coverage.limits.maxLines).toBe(1000);
      // Выборка ровная: прочитано и в первой половине периода, и во второй.
      const half = s.coverage.buckets.length / 2;
      expect(s.coverage.buckets.slice(0, half).some((b) => b > 0)).toBe(true);
      expect(s.coverage.buckets.slice(half).some((b) => b > 0)).toBe(true);
    } finally {
      await r.app.close();
      await r.svc.close();
    }
  }, 60_000);

  it('предел времени: чтение останавливается, прочитанное остаётся, пометка «время»', async () => {
    const r = await rig();
    try {
      const config = r.config;
      const slow = new Backends(config, { createAdapter: (_id, cfg) => new MockBackend({ ...(cfg as never as object), latencyMs: 40 } as never, { anchorMs: ANCHOR }) });
      const env = config.config.projects.pay!.environments.demo!;
      const job = new DigestJob(
        'd-time',
        'k',
        {
          project: 'pay',
          envId: 'demo',
          env,
          selector: env.selector,
          preset: '24h',
          fromMs: ANCHOR - 24 * 60 * MIN,
          toMs: ANCHOR,
          retentionDays: null,
          profile: builtinProfile(),
          filter: exchangeFilter(BUILTIN_PROFILE),
          limits: { maxLines: 200_000, maxSeconds: 0.3, maxLinesPerQuery: 5000 },
          parallel: 1,
        },
        { backends: slow, now: () => ANCHOR, warn: () => {}, resolver: () => null },
      );
      await job.start();
      const s = job.state();
      expect(s.status).toBe('done');
      expect(s.coverage.stoppedBy).toBe('time');
      expect(s.coverage.windowsRead).toBeGreaterThan(0);
      expect(s.coverage.windowsRead).toBeLessThan(96);
      expect(s.coverage.share).toBeCloseTo(s.coverage.windowsRead / 96, 5);
      // Без справочника строки — по хостам.
      expect(s.catalog).toBe(false);
      expect(s.rows.every((x) => x.method === null && x.key.startsWith('h:|'))).toBe(true);
    } finally {
      await r.app.close();
      await r.svc.close();
    }
  }, 30_000);

  it('окно, которое хранилище не отдало своим пределом, пропускается; остальные читаются', async () => {
    const r = await rig();
    try {
      const config = r.config;
      // Каждое четвёртое окно суток: первая страница окна (без границы в нс) получает отказ предела хранилища.
      const windowOf = (fromMs: number) => Math.round((fromMs + EXCHANGE_MARGIN_MS - (ANCHOR - 24 * 60 * MIN)) / (15 * MIN));
      const picky = new Backends(config, {
        createAdapter: (_id, cfg) => {
          const mock = new MockBackend(cfg as never, { anchorMs: ANCHOR });
          const lines = mock.queryLines.bind(mock);
          mock.queryLines = (q, sig) => (q.range.fromNs === undefined && windowOf(q.range.fromMs) % 4 === 0 ? Promise.reject(new BackendError('limit', { details: 'max entries limit per query exceeded' })) : lines(q, sig));
          return mock;
        },
      });
      const env = config.config.projects.pay!.environments.demo!;
      const job = new DigestJob('d-skip', 'k', { project: 'pay', envId: 'demo', env, selector: env.selector, preset: '24h', fromMs: ANCHOR - 24 * 60 * MIN, toMs: ANCHOR, retentionDays: null, profile: builtinProfile(), filter: exchangeFilter(BUILTIN_PROFILE), limits: { maxLines: 200_000, maxSeconds: 120, maxLinesPerQuery: 5000 }, parallel: 1 }, { backends: picky, now: () => ANCHOR, warn: () => {}, resolver: () => null });
      await job.start();
      const s = job.state();
      expect(s.status).toBe('done');
      expect(s.error).toBeNull();
      expect(s.coverage.windowsSkipped).toBe(24);
      expect(s.coverage.windowsRead).toBe(72);
      expect(s.coverage.share).toBeCloseTo(0.75, 5);
      expect(s.coverage.stoppedBy).toBe('lines');
    } finally {
      await r.app.close();
      await r.svc.close();
    }
  }, 30_000);

  it('идущая сводка без опроса останавливается и в память не идёт', async () => {
    const r = await rig();
    try {
      const store = new DigestJobs({ now: () => r.clock.t, timer: false });
      const config = r.config;
      const slow = new Backends(config, { createAdapter: (_id, cfg) => new MockBackend({ ...(cfg as never as object), latencyMs: 30 } as never, { anchorMs: ANCHOR }) });
      const env = config.config.projects.pay!.environments.demo!;
      const job = new DigestJob('d-poll', 'pay|demo|24h', { project: 'pay', envId: 'demo', env, selector: env.selector, preset: '24h', fromMs: ANCHOR - 24 * 60 * MIN, toMs: ANCHOR, retentionDays: null, profile: builtinProfile(), filter: null, limits: { maxLines: 200_000, maxSeconds: 120, maxLinesPerQuery: 5000 }, parallel: 1 }, { backends: slow, now: () => r.clock.t, warn: () => {}, resolver: () => null });
      store.add(job);
      void job.start();
      r.clock.t += 31_000;
      store.sweep();
      await job.done;
      expect(job.status).toBe('cancelled');
      expect(job.state().coverage.stoppedBy).toBe('cancelled');
      expect(store.reusable('pay|demo|24h', null, false)).toBeUndefined();
    } finally {
      await r.app.close();
      await r.svc.close();
    }
  }, 30_000);
});
