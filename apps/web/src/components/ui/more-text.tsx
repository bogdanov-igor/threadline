import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils.ts';

/** До стольких строк текст показывается целиком: ради одной лишней строки «Ещё» не нужно. */
const FULL_LINES = 5;

/**
 * Текст целиком, без подсказки. Длиннее пяти строк — четыре строки и «Ещё», раскрытый — «Свернуть».
 * Длина мерится до отрисовки и заново при смене ширины: на узком окне те же слова занимают больше строк.
 */
export function MoreText({ text, label, className, textClassName, 'data-testid': testId }: { text: string; /** Подпись перед текстом: «Что делать:». */ label?: ReactNode; className?: string; textClassName?: string; 'data-testid'?: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Высота всего текста видна и у свёрнутого: строки за краем считаются в scrollHeight.
    const measure = () => {
      const line = parseFloat(getComputedStyle(el).lineHeight);
      if (Number.isFinite(line) && line > 0) setLong(el.scrollHeight > line * FULL_LINES + 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  return (
    <div className={cn('flex min-w-0 flex-col items-start', className)} data-testid={testId}>
      <p ref={ref} className={cn('max-w-full min-w-0 [overflow-wrap:anywhere]', long && !open && 'line-clamp-4', textClassName)} data-selectable>
        {label}
        {text}
      </p>
      {long && (
        <button type="button" aria-expanded={open} className="mt-0.5 rounded-[4px] text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setOpen(!open)} data-testid="more-text-toggle">
          {t(open ? 'request.actionLess' : 'request.actionMore')}
        </button>
      )}
    </div>
  );
}
