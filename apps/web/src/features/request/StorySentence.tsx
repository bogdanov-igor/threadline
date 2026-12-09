// Фраза о запросе: что делал запрос → кто и что ответил на каком шаге → чем кончилось. Общая для страницы запроса и экрана Бизнеса.
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Arrow } from '@/components/ui/arrow.tsx';
import { shortDuration } from '@/lib/format.ts';
import { stepPhrase, type StoryStep } from './story.ts';

export interface StorySentenceProps {
  kind: 'error' | 'pending' | 'success';
  /** Что делал запрос: название входа или путь. */
  subject: string;
  step: StoryStep | null;
  result: string | null;
  /** Коды причины тихо в конце: только в «Подробно». */
  codes?: readonly string[];
  /** Сколько одинаковых причин: «×3» после решающей части. */
  count?: number;
  /** У успеха: сколько шагов прошло и за сколько. */
  passed?: number;
  durationMs?: number;
  /** Нажатие на решающую часть: выбрать шаг. Нет — часть просто текст. */
  onStep?: ((id: string) => void) | undefined;
  /** Невидимая копия, которая держит место: без меток для проверок. */
  shadow?: boolean;
}

/** Решающая часть нажимается как кнопка, но переносится вместе с фразой: настоящая кнопка держала бы её одним блоком. */
export function StorySentence({ kind, subject, step, result, codes = [], count = 1, passed = 0, durationMs = 0, onStep, shadow = false }: StorySentenceProps) {
  const { t } = useTranslation();
  const lead = <span className="font-semibold text-foreground">{subject}</span>;
  if (kind === 'success') {
    const duration = shortDuration(durationMs);
    return (
      <>
        {lead}: {passed > 0 ? t(passed === 2 ? 'request.story.passedBoth' : 'request.story.passed', { count: passed, duration }) : t('request.story.passedPlain', { duration })}
      </>
    );
  }
  const phrase = step ? stepPhrase(step) : null;
  const id = step?.id ?? null;
  const go = onStep && id ? () => onStep(id) : null;
  const onKey = (e: KeyboardEvent) => {
    if (!go || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    go();
  };
  return (
    <>
      {lead}
      {phrase && (
        <>
          <Arrow />
          {go ? (
            <span
              role="button"
              tabIndex={0}
              title={t('request.story.toStep')}
              onClick={go}
              onKeyDown={onKey}
              className="cursor-pointer rounded-[3px] font-medium text-foreground underline decoration-foreground/35 decoration-dotted underline-offset-[3px] hover:decoration-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              data-testid="story-step"
            >
              {phrase}
            </span>
          ) : (
            <span className="font-medium text-foreground" data-testid={shadow ? undefined : 'story-step'}>
              {phrase}
            </span>
          )}
          {count > 1 && <span className="tabular text-danger"> ×{count}</span>}
        </>
      )}
      {result && (
        <>
          <Arrow />
          <span data-testid={shadow ? undefined : 'story-result'}>{result}</span>
        </>
      )}
      {codes.length > 0 && <span className="tabular text-[12.5px] text-muted-foreground"> · {codes.join(' · ')}</span>}
    </>
  );
}
