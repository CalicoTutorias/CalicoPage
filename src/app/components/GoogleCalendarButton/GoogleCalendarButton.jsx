'use client';

import { useState, useEffect, useCallback } from 'react';
import { Roboto } from 'next/font/google';
import { useI18n } from '../../../lib/i18n';
import CalendarService from '../../services/integrations/CalendarService';
import { Button } from '@/components/ui/button';
import GoogleGLogo from './GoogleGLogo';
import './GoogleCalendarButton.css';

// Mínimo entre re-consultas de /api/calendar/check-connection al volver a la pestaña.
const VISIBILITY_RECHECK_MS = 60_000;

/** Roboto Medium — required for custom Sign in with Google–style buttons per Google branding */
const robotoMedium = Roboto({
  weight: '500',
  subsets: ['latin'],
  display: 'swap',
});

export default function GoogleCalendarButton() {
  const { t } = useI18n();
  const [connectionStatus, setConnectionStatus] = useState('checking');
  const [isLoading, setIsLoading] = useState(false);
  const [lastChecked, setLastChecked] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  const checkConnectionStatus = useCallback(async () => {
    try {
      setConnectionStatus('checking');
      const data = await CalendarService.checkConnection();

      if (data.connected) {
        setConnectionStatus('connected');
      } else if (data.status === 'reauth_required') {
        // Google rechazó el refresh token guardado: hay que pasar otra vez
        // por el consentimiento. Mismo botón que conectar, con aviso.
        setConnectionStatus('expired');
      } else {
        setConnectionStatus('disconnected');
      }

      setLastChecked(new Date());
    } catch (error) {
      console.error('Error checking Google Calendar connection:', error);
      setConnectionStatus('disconnected');
    }
  }, []);

  const handleConnect = async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const redirected = await CalendarService.initiateAuth();
      if (!redirected) {
        setErrorMessage(t('googleCalendar.connectError'));
        setIsLoading(false);
      } else {
        // The page is leaving; if the tutor stays to keep unsaved changes, the
        // button has to work again.
        setTimeout(() => setIsLoading(false), 2000);
      }
    } catch (error) {
      console.error('Error connecting to Google Calendar:', error);
      setErrorMessage(t('googleCalendar.connectError'));
      setIsLoading(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      setIsLoading(true);

      await CalendarService.disconnect();

      setConnectionStatus('disconnected');

      window.dispatchEvent(new CustomEvent('calendar-status-update'));
    } catch (error) {
      console.error('Error disconnecting Google Calendar:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    checkConnectionStatus();
    let lastVisibilityCheck = Date.now();

    // Al volver a la pestaña solo se re-consulta si pasó un rato: el estado
    // de conexión no cambia solo, y cada alt-tab era una invocación de API.
    const handleVisibilityChange = () => {
      if (document.hidden) return;
      if (Date.now() - lastVisibilityCheck < VISIBILITY_RECHECK_MS) return;
      lastVisibilityCheck = Date.now();
      setTimeout(() => {
        checkConnectionStatus();
      }, 400);
    };

    const handleStorageChange = () => {
      checkConnectionStatus();
    };

    const handleCalendarUpdate = () => {
      setTimeout(() => {
        checkConnectionStatus();
      }, 400);
    };

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('calendar-status-update', handleCalendarUpdate);

    return () => {
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('calendar-status-update', handleCalendarUpdate);
    };
  }, [checkConnectionStatus]);

  if (connectionStatus === 'connected') {
    return (
      <Button
        type="button"
        variant="danger"
        size="sm"
        loading={isLoading}
        onClick={handleDisconnect}
        title={t('googleCalendar.connectedTooltip', { time: lastChecked?.toLocaleTimeString() ?? '—' })}
      >
        {t('googleCalendar.disconnectCalendar')}
      </Button>
    );
  }

  const checking = connectionStatus === 'checking';
  const expired = connectionStatus === 'expired';
  const waitingText = checking ? t('googleCalendar.checking') : t('googleCalendar.loading');
  return (
    <div className="google-calendar-container">
      {expired && <p className="google-calendar-notice" role="status">{t('googleCalendar.sessionExpiredNotice')}</p>}
      {/* eslint-disable-next-line no-restricted-syntax -- Google's brand rules set this look */}
      <button
        type="button"
        className={`google-calendar-btn ${robotoMedium.className}`}
        onClick={handleConnect}
        disabled={isLoading || checking}
        title={t(expired ? 'googleCalendar.expiredTooltip' : 'googleCalendar.connectTooltip')}
      >
        {isLoading || checking ? waitingText : (
          <>
            <GoogleGLogo size={18} />
            {t('googleCalendar.continueWithGoogle')}
          </>
        )}
      </button>
      {errorMessage && <p className="google-calendar-notice google-calendar-notice--error" role="alert">{errorMessage}</p>}
    </div>
  );
}
