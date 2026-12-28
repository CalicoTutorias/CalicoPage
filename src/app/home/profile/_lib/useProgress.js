'use client';

import { useCallback, useEffect, useState } from 'react';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';
import { progressOf } from './progress';

/** The sessions of `role` and the figures that come from them. */
export default function useProgress(role, userId) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    TutoringSessionService.listMine(role).catch(() => ({ success: false })).then((list) => {
      if (active) setResult({ role, sessions: list.success ? list.sessions : null, progress: list.success ? progressOf(list.sessions) : null });
    });
    return () => { active = false; };
  }, [role, userId, attempt]);

  /** Reads them again, with the old ones in view meanwhile. */
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const retry = useCallback(() => {
    setResult(null);
    reload();
  }, [reload]);

  const loading = result?.role !== role; // the other role's sessions do not count
  return {
    loading,
    failed: !loading && !result.sessions,
    sessions: loading ? null : result.sessions,
    progress: loading ? null : result.progress,
    reload,
    retry,
  };
}
