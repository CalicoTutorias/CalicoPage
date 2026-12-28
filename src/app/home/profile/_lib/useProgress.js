'use client';

import { useCallback, useEffect, useState } from 'react';
import { TutoringSessionService } from '@/app/services/core/TutoringSessionService';
import { progressOf } from './progress';

/**
 * The figures of `role`, plus what tutors think of the student
 * (`studentRating`: { average, count }, null when it could not be read).
 */
export default function useProgress(role, userId) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    Promise.all([
      TutoringSessionService.listMine(role).catch(() => ({ success: false })),
      role === 'student' ? TutoringSessionService.getMyStudentRating().catch(() => null) : null,
    ]).then(([list, studentRating]) => {
      if (active) setResult({ role, progress: list.success ? progressOf(list.sessions) : null, studentRating });
    });
    return () => { active = false; };
  }, [role, userId, attempt]);

  const retry = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);

  const loading = result?.role !== role; // the other role's figures do not count
  return {
    loading,
    failed: !loading && !result.progress,
    progress: loading ? null : result.progress,
    studentRating: loading ? null : result.studentRating,
    retry,
  };
}
