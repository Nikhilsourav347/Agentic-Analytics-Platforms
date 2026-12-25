import { useCallback, useEffect, useState } from 'react';
import { BackendHealth, fetchHealth } from '../services/api';

export function useHealth() {
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setHealth(await fetchHealth());
      setError(null);
    } catch (err: any) {
      setHealth(null);
      setError(err?.message ?? 'Backend unreachable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { health, error, loading, refresh };
}
