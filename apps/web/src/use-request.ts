import { useCallback, useState } from 'react';

// What the page shows about a request: that it is running, or why it failed.
export function useRequest(failure: string) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  // Tells whether the request succeeded.
  const run = useCallback(
    async (request: () => Promise<void>) => {
      setPending(true);
      setError(undefined);
      try {
        await request();
        return true;
      } catch (error) {
        setError(`${failure} ${(error as Error).message}`);
        return false;
      } finally {
        setPending(false);
      }
    },
    [failure],
  );
  return { pending, error, run };
}
