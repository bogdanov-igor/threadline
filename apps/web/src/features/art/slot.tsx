// Рисунки интерфейса в ленивом чанке: в главном чанке только место под рисунок. Размер места задаёт страница, поэтому появление рисунка ничего не сдвигает.
// Рисунки украшают: смысл несут заголовок и текст рядом, диктор рисунок не читает. Сбой загрузки оставляет место пустым.
import { lazy, Suspense, type ComponentType } from 'react';
import { loadBundle } from '@/i18n/bundles.ts';
import { cn } from '@/lib/utils.ts';
import type { ArtName } from './pictures.tsx';

export type { ArtName };

const Picture = lazy(
  (): Promise<{ default: ComponentType<{ name: ArtName }> }> =>
    loadBundle('art')
      .then(() => import('./pictures.tsx'))
      .catch(() => ({ default: () => null })),
);

/** Рисунок name в блоке className: в нём должны быть ширина и высота или пропорция. */
export function Art({ name, className }: { name: ArtName; className?: string }) {
  return (
    <span aria-hidden className={cn('block shrink-0', className)} data-art={name}>
      <Suspense fallback={null}>
        <Picture name={name} />
      </Suspense>
    </span>
  );
}
