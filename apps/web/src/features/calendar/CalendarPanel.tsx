// Календарь поля даты: месяц, время и пояс проекта. Ленивый чанк вместе со своими строками, react-day-picker и date-fns (vite.config.ts, чанк calendar).
// Дни и «сегодня» — по поясу проекта: Date здесь только хранит год, месяц и день, пояс браузера в расчёт не идёт.
import { timeZoneOffsetLabel } from '@threadline/core';
import { ChevronLeft, ChevronRight, Globe } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { DayPicker, type ChevronProps, type DayProps, type Matcher } from 'react-day-picker';
import { enGB, ru } from 'react-day-picker/locale';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { languageOf } from '@/i18n/languages.ts';
import { cn } from '@/lib/utils.ts';
import { formatWallTime, parseLogTime, wallTimeAt, type WallTime } from '@/lib/zoned-time.ts';

// Неделя с понедельника и в английском: даты в интерфейсе — «09.12.2026», как в британском английском.
const LOCALES = { ru, en: enGB } as const;

const CLOCK_INPUT = /^(\d{1,2})[:.]?(\d{2})(?:[:.]?(\d{2}))?$/;

/** Время суток из поля календаря: «18:10», «1810», «18:10:05». Неверное время — null. */
function parseClock(text: string): { hour: number; minute: number; second: number } | null {
  const m = CLOCK_INPUT.exec(text.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  const second = Number(m[3] ?? 0);
  return hour > 23 || minute > 59 || second > 59 ? null : { hour, minute, second };
}

const dayOf = (w: WallTime) => new Date(w.year, w.month - 1, w.day);
const clockOf = (w: Pick<WallTime, 'hour' | 'minute' | 'second'>, seconds: boolean) => formatWallTime({ year: 0, month: 1, day: 1, ...w }, seconds).slice(11);

function Chevron({ orientation, className }: ChevronProps) {
  const Icon = orientation === 'left' ? ChevronLeft : ChevronRight;
  return <Icon className={cn('size-4', className)} aria-hidden />;
}

/**
 * День за пределами месяцев, куда можно перейти (позже сегодня или раньше срока хранения). Библиотека такие дни не рисует, и в шестой строке
 * оставалась пустота: здесь они видны как недоступные.
 */
function Day({ day, modifiers, children, ...props }: DayProps) {
  return (
    <td {...props}>
      {modifiers.hidden && day.outside ? (
        <span aria-hidden className={cn(DAY_FACE, 'text-muted-foreground opacity-35')}>
          {day.date.getDate()}
        </span>
      ) : (
        children
      )}
    </td>
  );
}

const DAY_FACE = 'tabular mx-auto flex size-[34px] items-center justify-center rounded-[8px] text-[13px]';

const NAV_BUTTON =
  'inline-flex size-8 items-center justify-center rounded-[var(--radius-control)] text-foreground-2 transition-colors outline-none hover:bg-sunk focus-visible:ring-2 focus-visible:ring-ring aria-disabled:pointer-events-none aria-disabled:opacity-35';

// Состояние дня — атрибуты ячейки (data-selected, data-today, data-outside); кнопка внутри красится по ним.
const CLASS_NAMES = {
  root: 'w-[252px]',
  months: 'flex flex-col',
  month: 'grid grid-cols-[auto_1fr_auto] items-center gap-y-1.5',
  month_caption: 'flex h-8 items-center justify-center',
  caption_label: 'text-[14px] leading-5 font-semibold text-heading capitalize',
  button_previous: NAV_BUTTON,
  button_next: NAV_BUTTON,
  month_grid: 'col-span-3 w-full border-collapse',
  weekdays: '',
  weekday: 'h-7 w-9 p-0 text-center text-[12px] font-medium text-muted-foreground',
  weeks: '',
  week: '',
  day: 'size-9 p-0 text-center data-[outside]:[&>button]:text-muted-foreground data-[today]:[&>button]:font-semibold data-[today]:[&>button]:shadow-[inset_0_0_0_1px_var(--accent-line)] data-[selected]:[&>button]:bg-btn data-[selected]:[&>button]:font-semibold data-[selected]:[&>button]:text-btn-foreground data-[selected]:[&>button]:shadow-none data-[selected]:[&>button:hover]:bg-btn-hover',
  day_button: cn(DAY_FACE, 'text-foreground transition-colors outline-none hover:bg-sunk focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-35'),
  selected: '',
  today: '',
  outside: '',
  disabled: '',
  hidden: '',
  focused: '',
  chevron: '',
};

export interface CalendarPanelProps {
  /** Текст поля: из него берутся выбранный день и время. */
  text: string;
  timeZone: string;
  minMs?: number | undefined;
  seconds: boolean;
  onChange: (text: string) => void;
  onDone: () => void;
}

export default function CalendarPanel({ text, timeZone, minMs, seconds, onChange, onDone }: CalendarPanelProps) {
  const { t, i18n } = useTranslation();
  const timeId = useId();
  const locale = LOCALES[languageOf(i18n.language).code];
  const nowMs = Date.now();
  const parsed = parseLogTime(text, nowMs, timeZone);
  const wall = parsed.ok ? wallTimeAt(parsed.atMs, timeZone) : null;
  const today = wallTimeAt(nowMs, timeZone);
  const first = minMs !== undefined ? wallTimeAt(minMs, timeZone) : null;
  const [month, setMonth] = useState(() => dayOf(wall ?? today));
  const [clock, setClock] = useState(() => (wall ? clockOf(wall, seconds) : ''));
  const clockValid = clock.trim() === '' || parseClock(clock) !== null;

  // Время из поля календаря, иначе из текста, иначе полночь: день без времени поле не примет.
  const timeNow = () => parseClock(clock) ?? (wall ? { hour: wall.hour, minute: wall.minute, second: wall.second } : { hour: 0, minute: 0, second: 0 });
  const emit = (day: Pick<WallTime, 'year' | 'month' | 'day'>, time: { hour: number; minute: number; second: number }) =>
    onChange(formatWallTime({ year: day.year, month: day.month, day: day.day, ...time }, seconds));

  const pick = (d: Date | undefined) => {
    if (!d) return;
    const time = timeNow();
    if (clock.trim() === '' || !clockValid) setClock(clockOf(time, seconds));
    emit({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }, time);
  };

  const typeClock = (value: string) => {
    setClock(value);
    const time = parseClock(value);
    if (time) emit(wall ?? today, time);
  };

  const now = () => {
    const w = wallTimeAt(Date.now(), timeZone);
    setMonth(dayOf(w));
    setClock(clockOf(w, seconds));
    emit(w, w);
  };

  const clockKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onDone();
    }
  };

  const zone = `${timeZone}, ${timeZoneOffsetLabel(timeZone)}`;
  const zoneText = t('calendar.zone', { zone });
  const disabled: Matcher[] = [{ after: dayOf(today) }];
  if (first) disabled.push({ before: dayOf(first) });

  return (
    <div className="flex w-[252px] flex-col gap-3" data-testid="calendar">
      <DayPicker
        mode="single"
        required
        selected={wall ? dayOf(wall) : undefined}
        onSelect={pick}
        month={month}
        onMonthChange={setMonth}
        today={dayOf(today)}
        disabled={disabled}
        startMonth={first ? dayOf(first) : undefined}
        endMonth={dayOf(today)}
        locale={locale}
        navLayout="around"
        showOutsideDays
        fixedWeeks
        autoFocus
        classNames={CLASS_NAMES}
        components={{ Chevron, Day }}
      />
      <div className="flex items-center gap-2 border-t border-border pt-3">
        <label htmlFor={timeId} className="text-[13px] text-muted-foreground">
          {t('calendar.time')}
        </label>
        <Input
          id={timeId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={clock}
          placeholder={seconds ? t('calendar.timePlaceholderSeconds') : t('calendar.timePlaceholder')}
          aria-invalid={!clockValid || undefined}
          onChange={(e) => typeClock(e.target.value)}
          onKeyDown={clockKeys}
          className={cn('tabular h-8 text-center', seconds ? 'w-[92px]' : 'w-[72px]')}
        />
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={now}>
          {t('calendar.now')}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-muted-foreground" title={zoneText} data-testid="calendar-zone">
          <Globe className="size-3.5 shrink-0" aria-hidden />
          <span className="sr-only">{zoneText}</span>
          <span className="truncate" aria-hidden>
            {zone}
          </span>
        </p>
        <Button type="button" size="sm" onClick={onDone}>
          {t('calendar.done')}
        </Button>
      </div>
    </div>
  );
}
