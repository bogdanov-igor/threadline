// Страница «Сводка»: какие методы каких систем не удаются и как часто за 24 часа, 7 или 30 дней.
// Сначала словами — сколько обращений и сбоев, что не удаётся чаще всего и какая часть периода прочитана, затем таблица.
import { timeZoneOffsetLabel } from '@threadline/core';
import { DEFAULT_DIGEST_PERIOD, DIGEST_FAILURES, DIGEST_PERIOD_LIST, isDigestPeriod, type DigestPeriod, type DigestRow, type DigestState } from '@threadline/core/digest';
import { ArrowLeft, ChartColumn, Download, Loader2, PauseCircle, RotateCcw, ServerCrash } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { ContentPage } from '@/components/shell/Page.tsx';
import { PageSkeleton } from '@/components/states/PageSkeleton.tsx';
import { StateMessage } from '@/components/states/StateMessage.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Segmented } from '@/components/ui/segmented.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { Tooltip } from '@/components/ui/tooltip.tsx';
import { describeError } from '@/features/search/errors.ts';
import { ApiError } from '@/lib/api.ts';
import { formatInt, numberFormat, shortCid, shortDateTime } from '@/lib/format.ts';
import { readableDetails } from '@/lib/server-text.ts';
import { envPath, requestPath, type Selection } from '@/lib/selection.ts';
import { cn } from '@/lib/utils.ts';
import { useLayout } from '@/routes/Layout.tsx';
import { UnknownEnvironment } from '@/routes/UnknownPage.tsx';
import { causeText, csvName, digestCsv, leaderOf, rowName, shareOf, trendOf } from './model.ts';
import { isGone, useDigestState, useStartDigest } from './queries.ts';
import { Sparkline } from './Sparkline.tsx';

/** Доля: меньше 0,1% — «<0,1%», иначе до десятых. */
function percent(x: number): string {
  if (x <= 0) return numberFormat({ style: 'percent', maximumFractionDigits: 0 }).format(0);
  if (x < 0.001) return `<${numberFormat({ style: 'percent', maximumFractionDigits: 1 }).format(0.001)}`;
  return numberFormat({ style: 'percent', maximumFractionDigits: x < 0.1 ? 1 : 0 }).format(x);
}

function saveCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function DigestRoute() {
  const { data, selection } = useLayout();
  if (!data) return <PageSkeleton />;
  if (!selection) return <UnknownEnvironment />;
  return <DigestPage key={`${selection.project.id}/${(selection.envs ?? [selection.env]).map((e) => e.id).join(',')}`} selection={selection} />;
}

function DigestPage({ selection }: { selection: Selection }) {
  const { t } = useTranslation();
  const { project, env } = selection;
  const [qs, setQs] = useSearchParams();
  const raw = qs.get('period');
  const period: DigestPeriod = isDigestPeriod(raw) ? raw : DEFAULT_DIGEST_PERIOD;

  useEffect(() => {
    const before = document.title;
    document.title = `${t('digest.pageTitle', { env: env.name })} · ${project.name}`;
    return () => {
      document.title = before;
    };
  }, [t, env.name, project.name]);

  const toSearch = (
    <Button variant="secondary" asChild>
      <Link to={envPath(project.id, env.id)}>{t('digest.toSearch')}</Link>
    </Button>
  );
  if (selection.envs) {
    return (
      <ContentPage>
        <StateMessage art="stands" title={t('digest.multi.title')} text={t('digest.multi.text')}>
          {toSearch}
        </StateMessage>
      </ContentPage>
    );
  }
  if (env.kind === 'pr-stands') {
    return (
      <ContentPage>
        <StateMessage art="stands" title={t('digest.stands.title')} text={t('digest.stands.text')}>
          {toSearch}
        </StateMessage>
      </ContentPage>
    );
  }
  const setPeriod = (p: DigestPeriod) =>
    setQs(
      (prev) => {
        const n = new URLSearchParams(prev);
        if (p === DEFAULT_DIGEST_PERIOD) n.delete('period');
        else n.set('period', p);
        return n;
      },
      { replace: true },
    );
  return (
    <ContentPage className="flex flex-col gap-5 pt-4 lg:pt-5" data-testid="digest-page">
      <DigestBody key={period} selection={selection} period={period} onPeriod={setPeriod} />
    </ContentPage>
  );
}

function DigestBody({ selection, period, onPeriod }: { selection: Selection; period: DigestPeriod; onPeriod: (p: DigestPeriod) => void }) {
  const { t } = useTranslation();
  const { project, env } = selection;
  const start = useStartDigest(project.id, env.id);
  const { mutate } = start;
  const [id, setId] = useState<string | null>(null);
  const state = useDigestState(id);
  const gone = id !== null && state.isError && isGone(state.error);

  const run = useCallback(
    (fresh: boolean) =>
      mutate(
        { period, ...(fresh ? { fresh: true } : {}) },
        {
          onSuccess: (r) => {
            if (r) setId(r.id);
          },
        },
      ),
    [mutate, period],
  );
  // Запуск при открытии и после того, как сервер забыл сводку: повтор отдаст готовую, если она есть.
  const started = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (id !== null && !gone) return;
    if (started.current === id) return;
    started.current = id;
    run(false);
  }, [id, gone, run]);

  const s = state.data && !gone && state.data.id === id ? state.data : undefined;
  const done = s !== undefined && s.status !== 'running';

  const header = (
    <header className="flex flex-col gap-3" data-testid="digest-header">
      <Link to={envPath(project.id, env.id)} className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-foreground-2 hover:text-foreground" data-testid="digest-to-search">
        <ArrowLeft className="size-4" aria-hidden />
        {t('digest.toSearch')}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="flex min-w-0 items-center gap-2.5 text-title font-semibold tracking-[-0.01em] text-heading">
            {/* Тот же значок, что у ссылки на сводку со стартовой страницы, на плашке, как у карточек примеров. В строке заголовка: ширина блока не растёт. */}
            <span aria-hidden className="flex size-[26px] shrink-0 items-center justify-center rounded-[8px] bg-accent text-primary">
              <ChartColumn className="size-4" />
            </span>
            <span className="min-w-0">
              {t('digest.title')} <span className="font-normal text-muted-foreground">· {env.name}</span>
            </span>
          </h1>
          <p className="max-w-[720px] text-[13.5px] leading-5 text-foreground-2">{t('digest.intro')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label={t('digest.periodLabel')} value={period} options={DIGEST_PERIOD_LIST.map((p) => ({ value: p, label: t(`digest.period.${p}`), testId: `digest-period-${p}` }))} onChange={onPeriod} data-testid="digest-period" />
          <Tooltip content={t('digest.refreshHint')}>
            <Button variant="secondary" onClick={() => run(true)} disabled={!done || start.isPending} data-testid="digest-refresh">
              <RotateCcw className={start.isPending && done ? 'animate-spin' : undefined} aria-hidden />
              {t('digest.refresh')}
            </Button>
          </Tooltip>
          <Button variant="secondary" disabled={!done || !s || s.rows.length === 0} onClick={() => s && saveCsv(csvName(project.id, env.id, s), digestCsv(t, s))} data-testid="digest-csv">
            <Download aria-hidden />
            {t('digest.csv')}
          </Button>
        </div>
      </div>
    </header>
  );

  let body: ReactNode;
  if (start.error && !s) {
    const d = describeError(t, start.error);
    body = (
      <StateMessage icon={ServerCrash} tone="danger" title={t('digest.failed')} text={[d.title, d.advice ?? readableDetails(d.details)].filter(Boolean).join('. ')}>
        <Button onClick={() => run(false)}>
          <RotateCcw aria-hidden />
          {t('states.retry')}
        </Button>
      </StateMessage>
    );
  } else if (!s && state.isError && !gone) {
    const d = describeError(t, state.error);
    body = (
      <StateMessage icon={ServerCrash} tone="danger" title={t('digest.failed')} text={[d.title, d.advice ?? readableDetails(d.details)].filter(Boolean).join('. ')}>
        <Button onClick={() => void state.refetch()}>
          <RotateCcw aria-hidden />
          {t('states.retry')}
        </Button>
      </StateMessage>
    );
  } else if (!s || s.status === 'running') {
    body = <Running s={s} />;
  } else if (s.status === 'cancelled') {
    body = (
      <StateMessage icon={PauseCircle} title={t('digest.stopped.title')} text={t('digest.stopped.text')}>
        <Button onClick={() => run(true)}>
          <RotateCcw aria-hidden />
          {t('states.retry')}
        </Button>
      </StateMessage>
    );
  } else if (s.status === 'failed' && s.rows.length === 0) {
    const e = s.error ?? { code: 'unknown' };
    const d = describeError(t, new ApiError(e.code as never, 0, e.details, e.retryAfterSeconds));
    body = (
      <StateMessage icon={ServerCrash} tone="danger" title={t('digest.failed')} text={[d.title, d.advice ?? readableDetails(d.details)].filter(Boolean).join('. ')}>
        <Button onClick={() => run(true)}>
          <RotateCcw aria-hidden />
          {t('states.retry')}
        </Button>
      </StateMessage>
    );
  } else {
    body = <DigestResult s={s} selection={selection} />;
  }

  return (
    <>
      {header}
      <div aria-live="polite" className="flex min-w-0 flex-col gap-5" data-testid="digest-body" data-status={s?.status ?? 'starting'}>
        {body}
      </div>
    </>
  );
}

/** Ход подсчёта: доля прочитанных окон и что уже увидено. Таблица появляется целиком, когда подсчёт закончен: строки не прыгают. */
function Running({ s }: { s: DigestState | undefined }) {
  const { t } = useTranslation();
  const done = s?.progress.windowsDone ?? 0;
  const total = s?.progress.windowsTotal ?? 0;
  const ratio = total > 0 ? done / total : 0;
  return (
    <section className="flex max-w-[720px] flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-card p-5" data-testid="digest-running" aria-busy="true">
      <div className="flex items-center gap-2 text-[14px] font-semibold text-heading">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
        {t('digest.running.title')}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunk" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t('digest.running.progress', { done, total })}>
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.round(ratio * 100)}%` }} />
      </div>
      <p className="text-[13px] text-foreground-2 tabular-nums">
        {total > 0 ? t('digest.running.progress', { done: formatInt(done), total: formatInt(total) }) : <Skeleton className="inline-block h-3 w-40" />}
        {s && s.totals.total > 0 && <span className="text-muted-foreground"> · {t('digest.running.seen', { calls: t('digest.story.calls', { count: s.totals.total, n: formatInt(s.totals.total) }), failures: formatInt(s.totals.failures) })}</span>}
      </p>
    </section>
  );
}

function Story({ s }: { s: DigestState }) {
  const { t } = useTranslation();
  const { totals } = s;
  const leader = leaderOf(s.rows);
  const calls = t('digest.story.calls', { count: totals.total, n: formatInt(totals.total) });
  const systems = t('digest.story.systems', { count: totals.systems, n: formatInt(totals.systems) });
  let lead: string | null = null;
  if (leader) {
    const name = rowName(t, leader);
    const opts = { count: leader.failures, n: formatInt(leader.failures), system: name.system };
    lead = name.method ? t('digest.story.leader', { ...opts, method: name.method }) : t('digest.story.leaderSystem', opts);
  }
  return (
    <p className="max-w-[860px] text-[15px] leading-6 text-foreground" data-testid="digest-story">
      {t('digest.story.seen', { period: t(`digest.periodIn.${s.period.preset}`), calls, systems })}{' '}
      {totals.failures > 0 ? (
        <>
          <span className="font-semibold text-danger">{t('digest.story.failed', { failures: formatInt(totals.failures), share: percent(shareOf(totals.failures, totals.total)) })}</span>{' '}
          {lead}
        </>
      ) : (
        t('digest.story.noFailures')
      )}
    </p>
  );
}

/** Какая часть периода прочитана и почему не вся: числа сводки — увиденное, без досчёта. */
function Coverage({ s, timeZone }: { s: DigestState; timeZone: string }) {
  const { t } = useTranslation();
  const c = s.coverage;
  const lines = t('digest.coverage.lineCount', { count: c.linesRead, n: formatInt(c.linesRead) });
  const share = percent(c.share);
  const main =
    c.stoppedBy === 'lines'
      ? t('digest.coverage.lines', { lines, share, max: t('digest.coverage.maxLines', { count: c.limits.maxLines, n: formatInt(c.limits.maxLines) }) })
      : c.stoppedBy === 'time'
        ? t('digest.coverage.time', { lines, share, seconds: formatInt(c.limits.maxSeconds) })
        : c.stoppedBy === 'error'
          ? t('digest.coverage.error', { share })
          : t('digest.coverage.full', { lines });
  const partial = c.stoppedBy !== null;
  return (
    <div className={cn('flex max-w-[860px] flex-col gap-1 text-[13px] leading-5', partial ? 'text-warning' : 'text-muted-foreground')} data-testid="digest-coverage" data-partial={partial || undefined}>
      <p>
        {main} {c.filtered && <span className="text-muted-foreground">{t('digest.coverage.filtered')}</span>}
      </p>
      {c.windowsSkipped > 0 && <p>{t('digest.coverage.skipped', { count: c.windowsSkipped })}</p>}
      {partial && <p className="text-muted-foreground">{t('digest.coverage.sample')}</p>}
      {s.period.retentionDays !== null && <p className="text-muted-foreground">{t('digest.coverage.retention', { count: s.period.retentionDays, date: shortDateTime(s.period.fromMs, timeZone) })}</p>}
      <p className="text-muted-foreground">{t('digest.coverage.computed', { from: shortDateTime(s.period.fromMs, timeZone), to: shortDateTime(s.period.toMs, timeZone), zone: timeZoneOffsetLabel(timeZone) })}</p>
    </div>
  );
}

/** Готовая сводка: слова, доля прочитанного, таблица. Её же проверяет модульный тест. */
export function DigestResult({ s, selection }: { s: DigestState; selection: Selection }) {
  const { t } = useTranslation();
  const tz = selection.project.timezone;
  const reason = s.error ? describeError(t, new ApiError(s.error.code as never, 0, s.error.details, s.error.retryAfterSeconds)).title : null;
  return (
    <>
      <div className="flex flex-col gap-2.5">
        {s.totals.total > 0 && <Story s={s} />}
        <Coverage s={s} timeZone={tz} />
        {!s.catalog && (
          <p className="max-w-[860px] text-[13px] text-warning" data-testid="digest-no-catalog">
            {t('digest.noCatalog')}
          </p>
        )}
        {reason && (
          <p className="max-w-[860px] text-[13px] text-danger" role="alert">
            {t('digest.partialError', { reason })}
          </p>
        )}
      </div>
      {s.totals.total === 0 ? <StateMessage art="summary-empty" title={t('digest.empty.title')} text={t('digest.empty.text')} /> : <Table s={s} selection={selection} />}
    </>
  );
}

const TH = 'px-3 py-2 text-left text-[12px] font-medium whitespace-nowrap text-muted-foreground first:pl-4 last:pr-4';
const TD = 'px-3 py-3 align-top first:pl-4 last:pr-4';

function Table({ s, selection }: { s: DigestState; selection: Selection }) {
  const { t } = useTranslation();
  const hourly = s.period.preset === '24h';
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-card shadow-[var(--shadow-card)]">
        <table className="w-full min-w-[720px] border-collapse text-[13.5px]" aria-label={t('digest.table.label')} data-testid="digest-table">
          <thead className="border-b border-border bg-sub">
            <tr>
              <th scope="col" className={TH}>
                {t('digest.table.name')}
              </th>
              <th scope="col" className={cn(TH, 'text-right')}>
                {t('digest.table.calls')}
              </th>
              <th scope="col" className={cn(TH, 'text-right')}>
                {t('digest.table.failures')}
              </th>
              <th scope="col" className={TH}>
                {t('digest.table.share')}
              </th>
              <th scope="col" className={TH}>
                {t(hourly ? 'digest.table.trend24h' : 'digest.table.trend')}
              </th>
              <th scope="col" className={cn(TH, 'hidden xl:table-cell')}>
                {t('digest.table.errors')}
              </th>
              <th scope="col" className={cn(TH, 'hidden xl:table-cell')}>
                {t('digest.table.examples')}
              </th>
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r) => (
              <Row key={r.key} r={r} s={s} selection={selection} hourly={hourly} />
            ))}
          </tbody>
        </table>
      </div>
      {s.totals.rows > s.rows.length && <p className="text-[12.5px] text-muted-foreground">{t('digest.table.more', { count: s.rows.length, total: s.totals.rows })}</p>}
    </div>
  );
}

function Causes({ r }: { r: DigestRow }) {
  const { t } = useTranslation();
  if (r.errors.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="flex flex-col gap-0.5" data-testid="digest-causes">
      {r.errors.map((e, i) => (
        <li key={i} className="flex min-w-0 items-baseline gap-1.5">
          <span className={cn('min-w-0 truncate', e.kind === 'rule' ? 'text-foreground' : 'text-foreground-2')} title={causeText(t, e)}>
            {causeText(t, e)}
          </span>
          <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">× {formatInt(e.count)}</span>
        </li>
      ))}
    </ul>
  );
}

function Examples({ r, selection }: { r: DigestRow; selection: Selection }) {
  const { t } = useTranslation();
  const { project, env } = selection;
  if (r.examples.length === 0) return <span className="text-muted-foreground">{t('digest.row.noExamples')}</span>;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-0.5" data-testid="digest-examples">
      {r.examples.map((x) => (
        <li key={x.correlationId}>
          <Link
            to={requestPath(project.id, env.id, undefined, x.correlationId, x.fromMs, x.toMs)}
            title={x.correlationId}
            aria-label={t('digest.row.example', { cid: x.correlationId })}
            className={cn('font-mono text-[12px] underline-offset-2 hover:underline', DIGEST_FAILURES.has(x.outcome) ? 'text-primary' : 'text-foreground-2')}
            data-testid="digest-example"
          >
            {shortCid(x.correlationId)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Row({ r, s, selection, hourly }: { r: DigestRow; s: DigestState; selection: Selection; hourly: boolean }) {
  const { t } = useTranslation();
  const name = rowName(t, r);
  const share = shareOf(r.failures, r.total);
  const pending = r.counts.pending ?? 0;
  const declined = r.counts.decline ?? 0;
  return (
    <tr className="border-b border-border last:border-b-0" data-testid="digest-row" data-key={r.key}>
      <td className={cn(TD, 'min-w-[220px]')}>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-semibold text-heading" data-testid="digest-system">
            {name.system}
          </span>
          {name.method ? (
            <span className="text-foreground-2" data-testid="digest-method">
              {name.method}
            </span>
          ) : (
            r.system && <span className="text-muted-foreground">{t('digest.row.otherMethods')}</span>
          )}
          {r.host && r.system && <span className="font-mono text-[12px] text-muted-foreground" data-testid="digest-host">{r.host}</span>}
          {/* Уже 1280px причины и примеры стоят под названием. */}
          {(r.errors.length > 0 || r.examples.length > 0) && (
            <div className="mt-1.5 flex flex-col gap-1 text-[12.5px] xl:hidden">
              {r.errors.length > 0 && <Causes r={r} />}
              {r.examples.length > 0 && <Examples r={r} selection={selection} />}
            </div>
          )}
        </div>
      </td>
      <td className={cn(TD, 'text-right whitespace-nowrap tabular-nums')}>
        <div>{formatInt(r.total)}</div>
        {pending > 0 && <div className="text-[12px] text-muted-foreground">{t('digest.row.pending', { count: pending })}</div>}
      </td>
      <td className={cn(TD, 'text-right whitespace-nowrap tabular-nums')}>
        <div className={r.failures > 0 ? 'font-semibold text-danger' : 'text-muted-foreground'}>{formatInt(r.failures)}</div>
        {declined > 0 && (
          <div className="text-[12px] text-warning" data-testid="digest-declines">
            {t('digest.row.declines', { count: declined })}
          </div>
        )}
      </td>
      <td className={cn(TD, 'whitespace-nowrap')}>
        <div className="flex items-center gap-2">
          <span className="w-12 text-right tabular-nums">{percent(share)}</span>
          <span className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-sunk lg:block" aria-hidden>
            <span className="block h-full rounded-full bg-danger" style={{ width: `${Math.min(100, Math.max(share > 0 ? 4 : 0, share * 100))}%` }} />
          </span>
        </div>
      </td>
      <td className={TD}>
        <Sparkline points={trendOf(r, s)} hourly={hourly} timeZone={selection.project.timezone} />
      </td>
      <td className={cn(TD, 'hidden max-w-[320px] xl:table-cell')}>
        <Causes r={r} />
      </td>
      <td className={cn(TD, 'hidden xl:table-cell')}>
        <Examples r={r} selection={selection} />
      </td>
    </tr>
  );
}
