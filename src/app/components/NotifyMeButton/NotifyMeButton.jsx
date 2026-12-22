'use client';

import { useState } from 'react';
import { Bell, Check, Loader2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import CourseNotifyService from '../../services/integrations/CourseNotifyService';
import './NotifyMeButton.css';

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

  const content = {
    idle: (
      <>
        <Bell size={16} aria-hidden />
        <span>{t('notifyMe.idle')}</span>
      </>
    ),
    loading: (
      <>
        <Loader2 size={16} aria-hidden className="notify-me-button__spinner" />
        <span>{t('notifyMe.loading')}</span>
      </>
    ),
    success: (
      <>
        <Check size={16} aria-hidden />
        <span>{t('notifyMe.success')}</span>
      </>
    ),
    subscribed: (
      <>
        <Check size={16} aria-hidden />
        <span>{t('notifyMe.subscribed')}</span>
      </>
    ),
    error: (
      <>
        <Bell size={16} aria-hidden />
        <span>{t('notifyMe.error')}</span>
      </>
    ),
  };

  return (
    <button
      type="button"
      className={`notify-me-button notify-me-button--${state} ${className}`}
      onClick={subscribe}
      disabled={state === 'loading' || state === 'success' || state === 'subscribed'}
    >
      {content[state] || content.idle}
    </button>
  );
}
