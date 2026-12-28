'use client';

import { useState } from 'react';
import { Bell, Check } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import CourseNotifyService from '../../services/integrations/CourseNotifyService';
import { Button } from '@/components/ui/button';

export default function NotifyMeButton({ courseId, source = 'unknown', className = '', onCourseAvailable }) {
  const { t } = useI18n();
  const [state, setState] = useState('idle');

  if (!courseId || state === 'hidden') return null;

  const subscribe = async (event) => {
    event.stopPropagation();
    if (state === 'loading' || state === 'subscribed' || state === 'success') return;

    setState('loading');
    const result = await CourseNotifyService.subscribe(courseId, source);

    if (result.status === 401) {
      setState('idle');
      window.location.href = '/auth/login';
      return;
    }

    const nextState = result.data?.state;
    if (result.ok && nextState === 'created') {
      setState('success');
      return;
    }
    if (result.ok && nextState === 'already_subscribed') {
      setState('subscribed');
      return;
    }
    if (result.ok && nextState === 'course_available') {
      setState('hidden');
      onCourseAvailable?.(result.data?.availableTutorCount ?? 1);
      return;
    }

    setState('error');
  };

  const Icon = state === 'success' || state === 'subscribed' ? Check : Bell;

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className={className}
      onClick={subscribe}
      loading={state === 'loading'}
      disabled={state === 'success' || state === 'subscribed'}
    >
      <Icon aria-hidden="true" />
      {t(`notifyMe.${state}`)}
    </Button>
  );
}
