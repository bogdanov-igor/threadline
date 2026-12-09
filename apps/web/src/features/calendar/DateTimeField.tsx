// Поле даты и времени: текст в формате интерфейса («09.12.2026 18:10») и календарь продукта рядом. Календарь браузера не участвует:
// в окне приложения на macOS он открывался на языке системы и в её оформлении. Сам календарь лежит в ленивом чанке.
import { CalendarDays } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps, type ComponentType, type KeyboardEvent, type RefObject } from 'react';
import { Input } from '@/components/ui/input.tsx';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover.tsx';
import { loadBundle } from '@/i18n/bundles.ts';
import { moveTab } from '@/lib/focus.ts';
import { cn } from '@/lib/utils.ts';
import type { CalendarPanelProps } from './CalendarPanel.tsx';

const loadPanel = () => loadBundle('calendar').then(() => import('./CalendarPanel.tsx'));
// Сбой загрузки чанка оставляет поле: дата вводится с клавиатуры.
const CalendarPanel = lazy((): Promise<{ default: ComponentType<CalendarPanelProps> }> => loadPanel().catch(() => ({ default: () => null })));

/** Размер календаря до загрузки чанка: окно не меняет размер, когда он появляется. */
const PANEL_BOX = 'h-[379px] w-[252px]';

export interface DateTimeFieldProps extends Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange' | 'ref' | 'min' | 'max' | 'step'> {
  value: string;
  onValueChange: (text: string) => void;
  /** Пояс проекта: календарь показывает его дни и время, «сегодня» — по нему. */
  timeZone: string;
  /** Подпись кнопки календаря для наведения и диктора. */
  calendarLabel: string;
  /** Имя окна календаря для диктора: подпись поля. */
  dialogLabel: string;
  /** Самый ранний день, который можно выбрать: начало срока хранения логов. */
  minMs?: number;
  /** Календарь сохраняет секунды: время вставлено из лога. */
  seconds?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}

export function DateTimeField({ value, onValueChange, timeZone, calendarLabel, dialogLabel, minMs, seconds = false, inputRef, className, onKeyDown, disabled, ...props }: DateTimeFieldProps) {
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  const [open, setOpen] = useState(false);
  // Поле живёт только в открытом окне периода: календарь там почти всегда нужен, чанк грузится сразу, окно календаря открывается без ожидания.
  useEffect(() => {
    void loadPanel().catch(() => undefined);
  }, []);

  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if ((e.altKey && e.key === 'ArrowDown') || e.key === 'F4') {
      // Как у списков и полей даты в системах: Alt+↓ открывает выбор с клавиатуры.
      e.preventDefault();
      setOpen(true);
    } else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Внутри окна Tab идёт по кругу: окно в портале, без этого фокус ушёл бы в конец страницы и окно закрылось бы.
      if (moveTab(e.currentTarget, e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
      }
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverAnchor asChild>
        <div className="relative min-w-0">
          <Input
            {...props}
            ref={ref}
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={value}
            disabled={disabled}
            onChange={(e) => onValueChange(e.target.value)}
            onKeyDown={keys}
            className={cn('tabular pr-9', className)}
          />
          {/* Мышью; с клавиатуры — Alt+↓. Отдельной остановки Tab нет: порядок окна остаётся «Начало, Конец, Применить, Отмена». */}
          <PopoverTrigger asChild>
            <button
              type="button"
              tabIndex={-1}
              aria-label={calendarLabel}
              title={calendarLabel}
              disabled={disabled}
              data-testid="date-time-calendar"
              className="absolute top-1/2 right-0.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-sunk hover:text-foreground disabled:pointer-events-none aria-expanded:bg-accent aria-expanded:text-accent-foreground"
            >
              <CalendarDays className="size-4" aria-hidden />
            </button>
          </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={6}
        aria-label={dialogLabel}
        className="w-auto max-w-none p-3"
        data-testid="date-time-popover"
        // Фокус ставит сам календарь: на выбранный день или на сегодня.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          ref.current?.focus();
        }}
      >
        <Suspense fallback={<div className={PANEL_BOX} aria-busy="true" />}>
          <CalendarPanel text={value} timeZone={timeZone} minMs={minMs} seconds={seconds} onChange={onValueChange} onDone={() => setOpen(false)} />
        </Suspense>
      </PopoverContent>
    </Popover>
  );
}
