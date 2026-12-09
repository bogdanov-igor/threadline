// «Что делать» из справочника: под фразой о запросе, на экране Бизнеса и в блоке «Что случилось» на странице операции. Отдельный файл: страница операции не тянет страницу запроса.
import { useTranslation } from 'react-i18next';
import { MoreText } from '@/components/ui/more-text.tsx';
import { cn } from '@/lib/utils.ts';

/** Текст целиком; длинный — четыре строки и «Ещё». Подсказки с тем же текстом нет: он весь на экране. */
export function WhatToDo({ text, className }: { text: string; /** Отступ и размер под место: по умолчанию под строкой со значком. */ className?: string }) {
  const { t } = useTranslation();
  return <MoreText text={text} label={<b className="font-semibold">{t('catalog.step.action')}: </b>} className={cn('mt-1 pl-6 text-[12px] leading-4', className)} textClassName="text-foreground" data-testid="reason-action" />;
}
