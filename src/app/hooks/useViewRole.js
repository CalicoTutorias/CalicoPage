'use client';

import { useSyncExternalStore } from 'react';

function subscribe(onChange) {
  window.addEventListener('role-change', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener('role-change', onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** The view the person is in: 'tutor' only for an approved tutor who chose it. */
export default function useViewRole(isTutor) {
  const saved = useSyncExternalStore(subscribe, () => localStorage.getItem('rol'), () => null);
  return isTutor && saved === 'tutor' ? 'tutor' : 'student';
}
