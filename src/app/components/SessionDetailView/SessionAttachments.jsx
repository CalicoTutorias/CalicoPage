'use client';

/**
 * SessionAttachments — the files the students sent for a session, with
 * presigned download links. With `canUpload` (a student of the session) they
 * can add more: the session-scoped upload flow derives the subject on the
 * server and checks that the caller takes part, then the list is read again.
 */

import { useCallback, useEffect, useState } from 'react';
import { Paperclip, Plus, UploadCloud } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { authFetch } from '../../services/authFetch';
import AttachmentList from '../AttachmentList/AttachmentList';
import FileUploader from '../FileUploader/FileUploader';
import { useFileUpload } from '../../hooks/useFileUpload';

const NS = 'sessionDetailView';
const MAX_PER_SESSION = 5;

export default function SessionAttachments({ sessionId, canUpload = false }) {
  const { t } = useI18n();
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorKey, setErrorKey] = useState(null); // 'upload.unavailable' | 'errors.attachmentsFailed'
  const [adding, setAdding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  const base = `/api/sessions/${encodeURIComponent(sessionId)}/attachments`;
  const getUploadUrls = useCallback(
    (files) => authFetch(`${base}/upload-urls`, { method: 'POST', body: JSON.stringify({ files }) }),
    [base],
  );
  const fileUpload = useFileUpload({ getUploadUrls });

  // State is only set in the promise callbacks, never synchronously in the effect.
  const load = useCallback(() => authFetch(base)
    .then(({ ok, data }) => {
      const loaded = ok && data?.success;
      setAttachments(loaded ? data.attachments || [] : []);
      if (loaded) setErrorKey(null);
      else setErrorKey(data?.code === 'FORBIDDEN' ? 'upload.unavailable' : 'errors.attachmentsFailed');
    })
    .catch(() => setErrorKey('errors.attachmentsFailed'))
    .finally(() => setLoading(false)), [base]);

  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    setUploadError(null);
    setSubmitting(true);
    try {
      // Register what the upload RETURNED: the hook's state is not readable yet here.
      const metas = await fileUpload.uploadFiles();
      const res = metas.length > 0
        ? await authFetch(`${base}/register`, { method: 'POST', body: JSON.stringify({ attachments: metas }) })
        : null;
      if (!res?.ok || !res.data?.success) {
        setUploadError(res?.data?.error || t(`${NS}.upload.failed`));
        return;
      }
      fileUpload.reset();
      setAdding(false);
      await load();
    } catch {
      setUploadError(t(`${NS}.upload.failed`));
    } finally {
      setSubmitting(false);
    }
  };

  const remaining = Math.max(0, MAX_PER_SESSION - attachments.length);
  const hasPending = fileUpload.files.some((f) => f.status === 'pending' || f.status === 'error');

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 shadow-sm">
      <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
        <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
        {t(`${NS}.attachments`)}
      </h3>
      {errorKey
        ? <p className="text-sm text-[var(--calico-body-muted)]">{t(`${NS}.${errorKey}`)}</p>
        : <AttachmentList attachments={attachments} loading={loading} />}

      {canUpload && !loading && !errorKey && (
        <div className="mt-3">
          {remaining === 0 ? (
            <p className="text-xs text-[var(--calico-body-muted)]">{t(`${NS}.upload.limit`, { max: MAX_PER_SESSION })}</p>
          ) : !adding ? (
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              {t(`${NS}.upload.add`)}
            </Button>
          ) : (
            <>
              <FileUploader fileUpload={fileUpload} maxFiles={remaining} disabled={submitting} />
              {uploadError && <p role="alert" className="mt-2 text-xs text-[var(--calico-danger-strong)]">{uploadError}</p>}
              <Button className="mt-3" loading={submitting} disabled={!hasPending} onClick={submit}>
                <UploadCloud aria-hidden="true" />
                {t(`${NS}.upload.submit`)}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
