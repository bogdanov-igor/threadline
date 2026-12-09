import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';

/*
 * Раскладка страниц — одно правило на всё приложение.
 * - Данные во всю ширину окна: результаты поиска, страница запроса, страница операции. Им нужна каждая колонка, поле — --page-gutter.
 * - Остальные страницы — колонка по центру окна (ContentPage): стартовая страница среды, «О Threadline», настройки и зона проекта,
 *   сводка, справочник, проекты, состояние сервиса. Колонка не шире --page-max (1280px), у страниц-форм в одну колонку —
 *   --page-narrow (880px). Поле страницы снаружи колонки: на узком окне края те же, что у шапки. Пустые экраны и ошибки
 *   (StateMessage) — узкий блок посередине.
 * - Документация и обучение стоят в той же колонке --page-max: меню, текст и «На странице» начинаются и кончаются там же,
 *   где содержимое остальных страниц.
 * - Шапка и строка поиска во всю ширину на всех страницах: при переходе между страницами их кнопки не прыгают.
 * Длинный текст внутри колонки не шире удобной строки: 65–75 знаков.
 */

/** Одно поле страницы на всё приложение (токен --page-gutter): те же у шапки, поэтому края совпадают. */
export const GUTTERS = 'px-[var(--page-gutter)]';

/** Колонка страницы с содержанием без своего поля: по центру, не шире --page-max. Для блока внутри элемента, у которого поле уже есть. */
export const CONTENT_COLUMN = 'mx-auto w-full max-w-[var(--page-max)]';

/** Ширина колонки вместе с полем страницы: обычная и у страниц-форм. */
const FRAME = {
  wide: 'max-w-[calc(var(--page-max)_+_var(--page-gutter)_*_2)]',
  narrow: 'max-w-[calc(var(--page-narrow)_+_var(--page-gutter)_*_2)]',
} as const;

/** Страница данных во всю ширину окна: страница запроса и операции в компактном виде, ссылка. */
export function Page({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('w-full py-5 lg:py-6', GUTTERS, className)} {...props} />;
}

/** Страница с содержанием: колонка по центру окна, поле страницы снаружи колонки. narrow — страница-форма в одну колонку. */
export function ContentPage({ narrow = false, className, ...props }: ComponentProps<'div'> & { narrow?: boolean }) {
  return <div className={cn('mx-auto w-full py-5 lg:py-6', GUTTERS, FRAME[narrow ? 'narrow' : 'wide'], className)} {...props} />;
}

/**
 * Страница в размер окна: результаты и запрос в рабочем режиме. Сама страница не прокручивается, прокручивать должны
 * её части (`min-h-0 overflow-y-auto`). В компактном режиме обычный поток: страница прокручивается. Высоту задаёт Layout по метке.
 */
export function WorkPage({ className, ...props }: ComponentProps<'div'>) {
  return <div data-work-page className={cn('flex w-full flex-col work:min-h-0 work:flex-1 work:overflow-hidden', className)} {...props} />;
}
