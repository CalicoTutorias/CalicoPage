"use client";

/**
 * "Study material" section of the event page, for a Confirmed registrant of
 * an event that has material (`materials.count > 0`).
 *  - locked (survey not answered yet): how many materials there are, plus the
 *    survey button once the survey is open. On a multi-day repaso it locks
 *    again when another day ends, until that day's survey is answered;
 *  - unlocked: the list. Each file download asks the API for a 5-minute
 *    presigned URL at click time and navigates to it (the response is an
 *    attachment, so the page stays put); a link opens in a new tab. Under it,
 *    the stars to rate all of it (F8.8).
 * Remount it (key) when `materials.unlocked` changes so the list is fetched.
 * Its anchor is `#material` (the survey thank-you links there): the page
 * loads before this section exists, so it scrolls itself into view.
 */

import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, FileText, Link2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EventService } from '../../services/core/EventService';
import { MaterialRatingInput } from '../../components/MaterialRating/MaterialRating';
import { useI18n } from '../../../lib/i18n';
import { materialLinkHost } from '@/shared/events/event-materials';
import { countKey } from '@/shared/utils/event-format';
import styles from '../eventos.module.css';

const MATERIAL_ANCHOR = 'material';

function formatSize(bytes, locale) {
  const fmt = (n) => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-CO', { maximumFractionDigits: 1 }).format(n);
  if (bytes >= 1024 * 1024) return `${fmt(bytes / 1024 / 1024)} MB`;
  return `${fmt(Math.max(1, bytes / 1024))} KB`;
}

export default function EventMaterials({ slug, materials, perSession = false, surveyPending, surveyLabel, onAnswerSurvey }) {
  const { t, locale } = useI18n();
  // status: 'loading' | 'ready' | 'error' (only used when unlocked)
  const [list, setList] = useState({ status: 'loading', files: [] });
  const [downloading, setDownloading] = useState(null); // material id
  const [downloadError, setDownloadError] = useState(false);
  const sectionRef = useRef(null);

  useEffect(() => {
    if (window.location.hash === `#${MATERIAL_ANCHOR}`) sectionRef.current?.scrollIntoView({ block: 'start' });
  }, []);

  useEffect(() => {
    if (!materials.unlocked) return undefined;
    let active = true;
    EventService.listMaterials(slug).then((res) => {
      if (!active) return;
      setList(res.success
        ? { status: 'ready', files: res.materials ?? [], myRating: res.myRating ?? null }
        : { status: 'error', files: [] });
    });
    return () => { active = false; };
  }, [slug, materials.unlocked]);

  const download = async (file) => {
    setDownloading(file.id);
    setDownloadError(false);
    const res = await EventService.getMaterialDownloadUrl(slug, file.id);
    setDownloading(null);
    if (res.success && res.url) window.location.assign(res.url);
    else setDownloadError(true);
  };

  return (
    <section id={MATERIAL_ANCHOR} ref={sectionRef} className={styles.materialSection}>
      <h2 className={styles.sectionTitle}>{t('events.materials.title')}</h2>

      {!materials.unlocked && (
        <div className={styles.materialLocked}>
          <div className={styles.callout} role="status">
            <Lock aria-hidden="true" />
            <p className={styles.calloutTitle}>
              {t(countKey(perSession ? 'events.materials.lockedSessions' : 'events.materials.locked', materials.count), {
                count: materials.count,
              })}
            </p>
          </div>
          {surveyPending && (
            <Button type="button" variant="primary" onClick={onAnswerSurvey}>
              {surveyLabel ?? t('events.detail.answerSurvey')}
            </Button>
          )}
        </div>
      )}

      {materials.unlocked && list.status === 'loading' && (
        <div className={`${styles.skeleton} ${styles.skeletonLine}`} aria-hidden="true" />
      )}
      {materials.unlocked && list.status === 'error' && (
        <p className={`${styles.callout} ${styles.calloutDanger}`} role="alert">{t('events.materials.loadError')}</p>
      )}
      {materials.unlocked && list.status === 'ready' && (
        <ul className={styles.materialList}>
          {list.files.map((file) => (
            <li key={file.id} className={styles.materialItem}>
              {file.url ? <Link2 aria-hidden="true" /> : <FileText aria-hidden="true" />}
              <span className={styles.materialInfo}>
                <span className={styles.materialName}>{file.fileName}</span>
                <span className={styles.materialMeta}>
                  {file.url ? materialLinkHost(file.url) : formatSize(file.fileSize, locale)}
                </span>
              </span>
              {file.url ? (
                <Button asChild variant="secondary" size="sm">
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('events.materials.openAria', { name: file.fileName })}
                  >
                    <ExternalLink aria-hidden="true" />
                    {t('events.materials.open')}
                  </a>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={downloading !== null}
                  aria-label={t('events.materials.downloadAria', { name: file.fileName })}
                  onClick={() => download(file)}
                >
                  <Download aria-hidden="true" />
                  {t('events.materials.download')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {materials.unlocked && list.status === 'ready' && list.files.length > 0 && (
        <MaterialRatingInput
          initialRating={list.myRating}
          onRate={(rating) => EventService.rateMaterials(slug, rating)}
        />
      )}
      {downloadError && (
        <p className={`${styles.callout} ${styles.calloutDanger}`} role="alert">{t('events.materials.downloadError')}</p>
      )}
    </section>
  );
}
