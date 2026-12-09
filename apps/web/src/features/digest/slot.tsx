// Страница «Сводка» в ленивом чанке: главный чанк от неё не растёт.
import { lazy, Suspense } from 'react';
import { PageSkeleton } from '@/components/states/PageSkeleton.tsx';
import { loadBundle } from '@/i18n/bundles.ts';

const DigestRoute = lazy(() =>
  loadBundle('digest')
    .then(() => import('./DigestPage.tsx'))
    .then((m) => ({ default: m.DigestRoute })),
);

export function DigestSlot() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DigestRoute />
    </Suspense>
  );
}
