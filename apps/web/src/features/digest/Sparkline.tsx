// Линия хода строки сводки: столбик на точку, высота — обращения, красная часть снизу — сбои. Точка без обращений — пустая,
// над тонкой линией основания. Непрочитанная точка — короткая жёлтая черта: пустота там не значит «обращений нет».
import { useTranslation } from 'react-i18next';
import { languageOf } from '@/i18n/languages.ts';
import { formatInt } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { TrendPoint } from './model.ts';

const W = 120;
const H = 28;

/** Подпись точки: час у суток, день у недели и месяца, во времени проекта. */
export function pointLabel(p: Pick<TrendPoint, 'fromMs' | 'toMs'>, hourly: boolean, timeZone: string, lang: string): string {
  const tag = languageOf(lang).tag;
  const f = new Intl.DateTimeFormat(tag, hourly ? { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { timeZone, day: 'numeric', month: 'short' });
  return hourly ? `${f.format(p.fromMs)}–${f.format(p.toMs)}` : f.format(p.fromMs);
}

export function Sparkline({ points, hourly, timeZone, className }: { points: readonly TrendPoint[]; hourly: boolean; timeZone: string; className?: string }) {
  const { t, i18n } = useTranslation();
  const n = points.length;
  if (n === 0) return null;
  const gap = n > 20 ? 1 : 2;
  const bar = Math.max(1, (W - gap * (n - 1)) / n);
  const max = Math.max(1, ...points.map((p) => p.total));
  const label = t('digest.trend.label', { unit: t(hourly ? 'digest.trend.byHour' : 'digest.trend.byDay'), values: points.map((p) => (p.coverage > 0 ? formatInt(p.failures) : '—')).join(', ') });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className={cn('block shrink-0 overflow-visible', className)} data-testid="digest-trend">
      <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} strokeWidth={1} className="stroke-border" />
      {points.map((p, i) => {
        const x = i * (bar + gap);
        const when = pointLabel(p, hourly, timeZone, i18n.language);
        const read = p.coverage <= 0 ? t('digest.trend.unread') : p.coverage < 1 ? t('digest.trend.partial', { share: `${Math.round(p.coverage * 100)}%` }) : null;
        const title = `${t('digest.trend.point', { when, calls: formatInt(p.total), failures: formatInt(p.failures) })}${read ? ` · ${read}` : ''}`;
        if (p.coverage <= 0) {
          return (
            <g key={i} data-unread>
              <title>{title}</title>
              <rect x={x} y={0} width={bar} height={H} className="fill-transparent" />
              <rect x={x} y={H - 3} width={bar} height={3} className="fill-warning-fill" />
            </g>
          );
        }
        const total = p.total > 0 ? Math.max(2, (p.total / max) * H) : 0;
        const failed = p.failures > 0 ? Math.max(2, (p.failures / max) * H) : 0;
        return (
          <g key={i} className={p.coverage < 1 ? 'opacity-60' : undefined}>
            <title>{title}</title>
            {/* Прозрачная подложка во всю высоту: подсказка открывается и над низким столбиком. */}
            <rect x={x} y={0} width={bar} height={H} className="fill-transparent" />
            {total > 0 && <rect x={x} y={H - total} width={bar} height={total} rx={bar > 3 ? 1 : 0} className="fill-muted-foreground/25" />}
            {failed > 0 && <rect x={x} y={H - failed} width={bar} height={failed} rx={bar > 3 ? 1 : 0} className="fill-danger" />}
          </g>
        );
      })}
    </svg>
  );
}
