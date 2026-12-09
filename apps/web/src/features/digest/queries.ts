// Сводка: запуск или готовая сводка сервера и опрос её состояния, пока она считается.
import { useMutation, useQuery } from '@tanstack/react-query';
import type { DigestCreated, DigestPeriod, DigestRequestBody, DigestState } from '@threadline/core/digest';
import { ApiError, apiGet, apiSend } from '@/lib/api.ts';

const enc = encodeURIComponent;

/** Сводки уже нет в памяти сервера: срок вышел или среду правили. */
export const isGone = (e: unknown): boolean => e instanceof ApiError && (e.code === 'search-expired' || e.status === 404);

export function useStartDigest(project: string, env: string) {
  return useMutation({
    mutationFn: (body: { period: DigestPeriod; fresh?: boolean }) =>
      apiSend<DigestCreated>('POST', `/api/projects/${enc(project)}/envs/${enc(env)}/digest`, body satisfies DigestRequestBody),
  });
}

/** Состояние сводки: опрос раз в секунду, пока она считается, и в скрытой вкладке тоже — иначе сервер остановит подсчёт. */
export function useDigestState(id: string | null) {
  return useQuery<DigestState>({
    queryKey: ['digest', id ?? ''],
    queryFn: ({ signal }) => apiGet<DigestState>(`/api/digests/${enc(id!)}`, signal),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.status === 'running' && !isGone(q.state.error) ? 1000 : false),
    refetchIntervalInBackground: true,
    retry: (count, e) => e instanceof ApiError && e.code === 'server-unreachable' && count < 2,
  });
}
