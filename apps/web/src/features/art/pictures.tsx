// Рисунки интерфейса языком знака «Маршрут»: нить через узлы, последний узел назван. Цвета только из переменных темы,
// поэтому рисунки верны в светлой и тёмной теме. Движение одно, при появлении, и только без prefers-reduced-motion (art.css).
import { useId, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import './art.css';

export type ArtName = 'hero' | 'empty' | 'storage' | 'storage-mini' | 'summary-empty' | 'stands' | 'lost' | 'locked' | 'all-known';

const BG = 'var(--background)';
const HEADING = 'var(--heading)';
const LINE = 'var(--input)';
const MUTED = 'var(--muted-foreground)';
const PRIMARY = 'var(--primary)';
const DANGER = 'var(--danger)';
const WARNING = 'var(--warning)';
const SUCCESS = 'var(--success)';

/** Задержка движения элемента: art.css читает её из --d. */
const at = (seconds: number) => ({ '--d': `${seconds}s` }) as CSSProperties;

/** Имена градиентов и узоров: рисунков на странице бывает несколько, у каждого свои. */
const useSvgId = () => `art-${useId().replace(/[^\w-]/g, '')}`;

/** Узел пути: кольцо цвета текста, как в знаке. Пустая середина закрашена фоном, нить в ней не видна. */
function Ring({ x, y, r = 6.5, stroke = HEADING, width = 2, dashed = false, fill = BG }: { x: number; y: number; r?: number; stroke?: string; width?: number; dashed?: boolean; fill?: string }) {
  return <circle cx={x} cy={y} r={r} fill={fill} stroke={stroke} strokeWidth={width} strokeDasharray={dashed ? '2.6 2.6' : undefined} />;
}

/** Рамка маленького рисунка состояния, 112 на 72: точки холста, гаснущие к краям, и мягкий свет цвета состояния под главным. */
function Spot({ glow, children }: { glow?: { x: number; y: number; color: string }; children: ReactNode }) {
  const id = useSvgId();
  return (
    <svg viewBox="0 0 112 72" className="block h-full w-full overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <pattern id={`${id}-dots`} width={8} height={8} patternUnits="userSpaceOnUse">
          <circle cx={1} cy={1} r={0.8} fill={LINE} fillOpacity={0.45} />
        </pattern>
        <radialGradient id={`${id}-fade`}>
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </radialGradient>
        <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x={0} y={0} width={112} height={72}>
          <rect width={112} height={72} fill={`url(#${id}-fade)`} />
        </mask>
        {glow && (
          <radialGradient id={`${id}-glow`}>
            <stop offset="0" stopColor={glow.color} stopOpacity={0.2} />
            <stop offset="1" stopColor={glow.color} stopOpacity={0} />
          </radialGradient>
        )}
      </defs>
      <rect width={112} height={72} fill={`url(#${id}-dots)`} mask={`url(#${id}-mask)`} />
      {glow && <circle cx={glow.x} cy={glow.y} r={30} fill={`url(#${id}-glow)`} />}
      {children}
    </svg>
  );
}

/**
 * Главный рисунок стартовой страницы: путь запроса от приложения через шлюз и сервис к внешней системе.
 * Нить рисуется слева направо, узлы появляются, когда она до них доходит, последний узел — сбой с названием причины.
 */
function Hero() {
  const { t } = useTranslation();
  const id = useSvgId();
  const nodes = [
    { x: 52, y: 104, name: t('art.hero.app'), time: t('art.hero.ms', { n: 12 }), d: 0.1 },
    { x: 172, y: 60, name: t('art.hero.gateway'), time: t('art.hero.ms', { n: 41 }), d: 0.42 },
    { x: 292, y: 100, name: t('art.hero.service'), time: t('art.hero.ms', { n: 18 }), d: 0.74 },
  ];
  const fail = { x: 412, y: 72 };
  const cause = t('art.hero.cause');
  const tag = { w: Math.round(36 + cause.length * 6.7), h: 26 };
  const tagX = fail.x - tag.w / 2;
  const tagY = 18;
  return (
    <svg viewBox="0 0 520 160" className="block h-full w-full overflow-visible font-sans" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <pattern id={`${id}-dots`} width={16} height={16} patternUnits="userSpaceOnUse">
          <circle cx={2} cy={2} r={1.25} fill={LINE} fillOpacity={0.34} />
        </pattern>
        <radialGradient id={`${id}-fade`} cx="0.56" cy="0.52" r="0.58">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.55" stopColor="#fff" stopOpacity={0.8} />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </radialGradient>
        <mask id={`${id}-mask`} maskUnits="userSpaceOnUse" x={0} y={0} width={520} height={160}>
          <rect width={520} height={160} fill={`url(#${id}-fade)`} />
        </mask>
        <linearGradient id={`${id}-thread`} gradientUnits="userSpaceOnUse" x1={6} y1={0} x2={fail.x} y2={0}>
          <stop offset="0" stopColor={PRIMARY} stopOpacity={0} />
          <stop offset="0.13" stopColor={PRIMARY} />
          <stop offset="0.7" stopColor={PRIMARY} />
          <stop offset="0.97" stopColor={DANGER} />
        </linearGradient>
      </defs>
      {/* Точки холста, как у схемы запроса, гаснут к краям. */}
      <rect width={520} height={160} fill={`url(#${id}-dots)`} mask={`url(#${id}-mask)`} />
      {/* После сбоя запрос дальше не пошёл: продолжение пунктиром. */}
      <path d={`M ${fail.x + 22} ${fail.y} H 508`} stroke={LINE} strokeWidth={2} strokeDasharray="1.5 6" strokeOpacity={0.7} className="art-fade" style={at(1.25)} />
      <path
        d={`M 6 104 H 52 C 108 104, 116 60, 172 60 S 236 100, 292 100 S 356 ${fail.y}, ${fail.x} ${fail.y}`}
        stroke={`url(#${id}-thread)`}
        strokeWidth={3}
        pathLength={1}
        className="art-draw"
      />
      {nodes.map((n) => (
        <g key={n.x}>
          <g className="art-pop" style={at(n.d)}>
            <Ring x={n.x} y={n.y} r={9} width={2.5} />
            <circle cx={n.x} cy={n.y} r={3} fill={SUCCESS} />
          </g>
          <g className="art-fade" style={at(n.d + 0.1)} textAnchor="middle">
            <text x={n.x} y={n.y + 27} fontSize={12} fontWeight={500} fill="var(--foreground-2)">
              {n.name}
            </text>
            <text x={n.x} y={n.y + 42} fontSize={10.5} fill={MUTED} style={{ fontFamily: 'var(--font-mono)' }}>
              {n.time}
            </text>
          </g>
        </g>
      ))}
      {/* Сбой: закрашенный узел, ореол и название причины над ним. */}
      <g className="art-pop" style={at(1.08)}>
        <circle cx={fail.x} cy={fail.y} r={24} stroke={DANGER} strokeOpacity={0.2} strokeWidth={1} />
        <circle cx={fail.x} cy={fail.y} r={16.5} fill={DANGER} fillOpacity={0.13} />
        <circle cx={fail.x} cy={fail.y} r={9.5} fill={DANGER} />
        <path d={`M ${fail.x - 3} ${fail.y - 3} l 6 6 M ${fail.x + 3} ${fail.y - 3} l -6 6`} stroke={BG} strokeWidth={2} />
      </g>
      <circle cx={fail.x} cy={fail.y} r={16.5} stroke={DANGER} strokeWidth={1.5} className="art-ripple" style={at(1.2)} />
      <g className="art-fade" style={at(1.18)} textAnchor="middle">
        <text x={fail.x} y={fail.y + 31} fontSize={12} fontWeight={500} fill="var(--foreground-2)">
          {t('art.hero.external')}
        </text>
        <text x={fail.x} y={fail.y + 46} fontSize={10.5} fill={DANGER} style={{ fontFamily: 'var(--font-mono)' }}>
          {t('art.hero.s', { n: 30 })}
        </text>
      </g>
      <g className="art-rise" style={at(1.35)}>
        <rect x={tagX} y={tagY} width={tag.w} height={tag.h} rx={8} fill="var(--card)" stroke="var(--danger-line)" style={{ filter: 'drop-shadow(0 4px 10px rgb(0 39 100 / 0.08))' }} />
        <path d={`M ${fail.x - 5} ${tagY + tag.h} L ${fail.x} ${tagY + tag.h + 6} L ${fail.x + 5} ${tagY + tag.h}`} fill="var(--card)" stroke="var(--danger-line)" />
        <path d={`M ${fail.x - 4.2} ${tagY + tag.h - 0.6} H ${fail.x + 4.2}`} stroke="var(--card)" strokeWidth={1.6} />
        <circle cx={tagX + 13} cy={tagY + tag.h / 2} r={3.5} fill={DANGER} />
        <text x={tagX + 22} y={tagY + tag.h / 2 + 4.2} fontSize={12} fontWeight={600} fill={HEADING}>
          {cause}
        </text>
      </g>
    </svg>
  );
}

/** Ничего не нашлось: пустая лупа над пунктиром нити, узлов нет. */
function Empty() {
  return (
    <Spot glow={{ x: 56, y: 34, color: PRIMARY }}>
      <path d="M 6 50 C 22 50, 26 32, 42 32 S 62 50, 78 50 S 98 38, 106 38" stroke={LINE} strokeWidth={2} strokeDasharray="1.5 5" opacity={0.8} />
      <Ring x={14} y={49} r={5.5} stroke={LINE} dashed />
      <Ring x={98} y={40} r={5.5} stroke={LINE} dashed />
      <g className="art-pop" style={at(0.05)}>
        <circle cx={56} cy={34} r={17} fill={BG} />
        <circle cx={56} cy={34} r={17} fill="var(--accent)" fillOpacity={0.7} stroke={PRIMARY} strokeWidth={2.5} />
        <path d="M 49 34 h 14" stroke={PRIMARY} strokeWidth={2} strokeOpacity={0.35} strokeDasharray="2 4" />
        <path d="M 68.5 46.5 L 79 57" stroke={PRIMARY} strokeWidth={4.5} />
      </g>
    </Spot>
  );
}

/** Хранилище не подключено: нить из демо-проекта обрывается перед базой. compact — для строки призыва. */
function Storage({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <svg viewBox="0 0 44 32" className="block h-full w-full overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M 4 22 C 10 22, 11 12, 17 12" stroke={PRIMARY} strokeWidth={2} />
        <circle cx={18.5} cy={12} r={2.6} fill={PRIMARY} />
        <path d="M 22.5 13.5 h 3" stroke={PRIMARY} strokeWidth={1.6} strokeOpacity={0.5} />
        <ellipse cx={35} cy={8} rx={6.5} ry={2.4} fill="var(--bg-sub)" stroke={MUTED} strokeWidth={1.6} />
        <path d="M 28.5 8 v 16 c 0 3.2, 13 3.2, 13 0 v -16" fill="var(--bg-sub)" stroke={MUTED} strokeWidth={1.6} />
        <path d="M 28.5 16 c 0 3.2, 13 3.2, 13 0" stroke={MUTED} strokeWidth={1.3} />
        <ellipse cx={35} cy={8} rx={6.5} ry={2.4} fill="var(--bg-sub)" stroke={MUTED} strokeWidth={1.6} />
      </svg>
    );
  }
  return (
    <Spot glow={{ x: 89, y: 36, color: PRIMARY }}>
      <path d="M 8 52 C 22 52, 24 30, 38 30 S 50 40, 56 40" stroke={PRIMARY} strokeWidth={2.25} />
      <Ring x={10} y={52} r={5.5} />
      <circle cx={59} cy={40} r={4.2} fill={PRIMARY} />
      <path d="M 66 40 h 5" stroke={PRIMARY} strokeWidth={2} strokeOpacity={0.45} strokeDasharray="1.5 4" />
      <g className="art-pop" style={at(0.05)}>
        <path d="M 76 18 v 34 c 0 6, 26 6, 26 0 v -34" fill="var(--bg-sub)" stroke={MUTED} strokeWidth={2} />
        <path d="M 76 29.5 c 0 6, 26 6, 26 0 M 76 41 c 0 6, 26 6, 26 0" stroke={MUTED} strokeWidth={1.6} />
        <ellipse cx={89} cy={18} rx={13} ry={4.6} fill="var(--bg-sub)" stroke={MUTED} strokeWidth={2} />
      </g>
    </Spot>
  );
}

/** Сводке пока нечего показать: пустые столбики и ровная нить по низу. */
function SummaryEmpty() {
  const bars = [16, 26, 12, 32, 20, 14];
  return (
    <Spot>
      {bars.map((h, i) => (
        <rect key={i} x={14 + i * 15} y={56 - h} width={9} height={h} rx={2.5} stroke={LINE} strokeWidth={1.5} strokeDasharray="2.5 2.5" opacity={0.75} />
      ))}
      <path d="M 6 62 H 106" stroke="var(--border)" strokeWidth={1.5} />
      <path d="M 10 62 H 96" stroke={PRIMARY} strokeWidth={2.25} pathLength={1} className="art-draw" />
      <Ring x={10} y={62} r={4.5} />
      <g className="art-pop" style={at(0.9)}>
        <Ring x={100} y={62} r={5} stroke={PRIMARY} />
      </g>
    </Spot>
  );
}

/** Несколько сред или стенды: три нити рядом, сводка считается по одной. */
function Stands() {
  const rows = [16, 36, 56];
  return (
    <Spot glow={{ x: 56, y: 32, color: PRIMARY }}>
      {rows.map((y, i) => {
        const main = i === 1;
        const color = main ? PRIMARY : LINE;
        return (
          <g key={y} opacity={main ? 1 : 0.75}>
            <path d={`M 10 ${y} C 30 ${y}, 32 ${y - 7}, 52 ${y - 7} S 76 ${y}, 98 ${y}`} stroke={color} strokeWidth={main ? 2.25 : 1.75} strokeDasharray={main ? undefined : '1.5 4.5'} />
            <Ring x={12} y={y} r={main ? 5 : 4.2} stroke={main ? HEADING : LINE} width={main ? 2 : 1.6} dashed={!main} />
            <Ring x={52} y={y - 7} r={main ? 5 : 4.2} stroke={main ? HEADING : LINE} width={main ? 2 : 1.6} dashed={!main} />
            {main ? <circle cx={98} cy={y} r={5.6} fill={PRIMARY} /> : <Ring x={98} y={y} r={4.2} stroke={LINE} width={1.6} dashed />}
          </g>
        );
      })}
    </Spot>
  );
}

/** Нет такой страницы или среды: нить доходит до места, где узла нет. */
function Lost() {
  return (
    <Spot glow={{ x: 94, y: 36, color: WARNING }}>
      <path d="M 8 52 C 22 52, 24 30, 40 30 S 54 40, 62 42" stroke={PRIMARY} strokeWidth={2.25} />
      <path d="M 62 42 C 70 44, 74 42, 80 40" stroke={WARNING} strokeWidth={2} strokeDasharray="1.5 5" />
      <Ring x={10} y={52} r={5.5} />
      <Ring x={40} y={30} r={5.5} />
      <g className="art-pop" style={at(0.05)}>
        <circle cx={94} cy={36} r={13} fill="var(--warning-bg)" stroke={WARNING} strokeWidth={2} strokeDasharray="3.2 3.2" />
        <text x={94} y={41.5} textAnchor="middle" fontSize={16} fontWeight={700} fill={WARNING} className="font-sans">
          ?
        </text>
      </g>
    </Spot>
  );
}

/** Нет доступа: нить упирается в замок. */
function Locked() {
  return (
    <Spot glow={{ x: 92, y: 40, color: WARNING }}>
      <path d="M 8 52 C 22 52, 24 30, 40 30 S 58 42, 74 42" stroke={PRIMARY} strokeWidth={2.25} />
      <Ring x={10} y={52} r={5.5} />
      <Ring x={40} y={30} r={5.5} />
      <g className="art-pop" style={at(0.05)}>
        <path d="M 83 31 v -6 a 9 9 0 0 1 18 0 v 6" stroke={WARNING} strokeWidth={2.5} />
        <rect x={76} y={31} width={32} height={25} rx={6} fill="var(--warning-bg)" stroke={WARNING} strokeWidth={2.25} />
        <circle cx={92} cy={41.5} r={3} fill={WARNING} />
        <path d="M 92 44 v 5" stroke={WARNING} strokeWidth={2.25} />
      </g>
    </Spot>
  );
}

/** Неизвестного нет: все узлы пути узнаны. */
function AllKnown() {
  const nodes = [
    { x: 16, y: 48 },
    { x: 56, y: 26 },
    { x: 96, y: 44 },
  ];
  return (
    <Spot glow={{ x: 56, y: 32, color: SUCCESS }}>
      <path d="M 16 48 C 34 48, 36 26, 56 26 S 78 44, 96 44" stroke={SUCCESS} strokeOpacity={0.55} strokeWidth={2.25} pathLength={1} className="art-draw" />
      {nodes.map((n, i) => (
        <g key={n.x} className="art-pop" style={at(0.15 + i * 0.3)}>
          <circle cx={n.x} cy={n.y} r={9} fill={SUCCESS} />
          <path d={`M ${n.x - 3.8} ${n.y + 0.2} l 2.6 2.6 l 5 -5.2`} stroke={BG} strokeWidth={2.1} />
        </g>
      ))}
    </Spot>
  );
}

const PICTURES: Record<ArtName, () => ReactNode> = {
  hero: () => <Hero />,
  empty: () => <Empty />,
  storage: () => <Storage />,
  'storage-mini': () => <Storage compact />,
  'summary-empty': () => <SummaryEmpty />,
  stands: () => <Stands />,
  lost: () => <Lost />,
  locked: () => <Locked />,
  'all-known': () => <AllKnown />,
};

export default function Picture({ name }: { name: ArtName }) {
  return PICTURES[name]();
}
