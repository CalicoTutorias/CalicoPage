"use client";

import React from "react";
import "./SessionBookedModal.css";
import { useI18n } from "../../../lib/i18n";
import { formatColombiaDate, formatColombiaTme } from "@/shared/utils/timezone";
import CalicoCat from "@/app/components/BrandMotion/CalicoCat";
import { Button } from '@/components/ui/button';

/** After paying or booking from a package: it is booked, and the tutor still has to confirm it. */
export default function SessionBookedModal({ 
  isOpen, 
  onClose, 
  sessionData
}) {
  const { t, locale } = useI18n();
  
  if (!isOpen || !sessionData) return null;

  const formatDate = (dateTime) => {
    const colombiaDateStr = formatColombiaDate(dateTime);
    const colombiaTimeStr = formatColombiaTme(dateTime, locale === 'en' ? 'en-US' : 'es-ES');
    return {
      date: colombiaDateStr,
      time: colombiaTimeStr
    };
  };

  const { date, time } = sessionData.scheduledDateTime ? formatDate(sessionData.scheduledDateTime) : { date: '', time: '' };

  const title = t('availability.bookedModal.reservedTitle');

  return (
    <div className="session-booked-overlay" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="session-booked-modal" onClick={(e) => e.stopPropagation()}>
        <div className="session-booked-content">
          <div className="session-booked-header">
            <h1 className="session-booked-title">{title}</h1>
          </div>
          
          <div className="status-message">
            <p className="status-text">{t('availability.bookedModal.statusStudent')}</p>
          </div>

          <div className="cat-illustration" onClick={onClose}>
            <CalicoCat scene="success" move="cheer" />
          </div>

          <div className="thank-you-message">
            <p className="thank-you-text">{t('availability.bookedModal.thanksStudent')}</p>
            {date && time && (
              <p className="session-details">
                {t('availability.bookedModal.scheduled', { date, time })}
              </p>
            )}
          </div>

          <div className="modal-actions">
            <Button className="w-full" onClick={onClose}>
              {t('availability.bookedModal.ok')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
