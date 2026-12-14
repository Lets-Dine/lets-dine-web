import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/store';

/** The app's one query cache. Cleared on sign-out; see `queries.ts` for what lives in it. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      // A 4xx (no permission, gone) will not get better by asking again; only a dropped connection is worth a retry.
      retry: (count, error) => count < 2 && error instanceof ApiError && error.status === 0,
    },
  },
});
