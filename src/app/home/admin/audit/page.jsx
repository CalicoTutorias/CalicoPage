'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FileClock, Filter } from 'lucide-react';
import { AdminService } from '../../../services/core/AdminService';
import { useI18n } from '../../../../lib/i18n';
import AdminTabs, { AdminTabsFallback, useAdminTab } from '../_components/AdminTabs';
import IntegrationsView from './_components/IntegrationsView';

// Every action the admin logs (src/lib/services/admin-audit.service.js and the
// finance / user services), grouped the way the menu is. Labels live in i18n
// under admin.audit.actions.<ACTION>; an action missing here still shows up in
// the table, with its raw code.
const ACTION_GROUPS = [
  { key: 'tutors', actions: ['TUTOR_APPROVE', 'TUTOR_REJECT', 'TUTOR_SUSPEND', 'TUTOR_REINSTATE', 'TUTOR_AVAILABILITY_REMINDER', 'TUTOR_COURSE_RECRUIT', 'SEMESTER_RESTART', 'COURSE_APPROVE', 'COURSE_REJECT'] },
  { key: 'sessions', actions: ['MANUAL_SESSION_CREATE', 'MANUAL_SESSION_PAYMENT_CONFIRM', 'SESSION_RESCHEDULE', 'SESSION_REASSIGN_TUTOR', 'SESSION_CANCEL', 'SESSION_NO_SHOW_DECIDE', 'SESSION_CHAT_REVIEW', 'SESSION_MATERIAL_UPLOAD', 'SESSION_MATERIAL_DELETE', 'SESSION_PACKAGE_CREATE', 'SESSION_PACKAGE_CLOSE', 'SESSION_PACKAGE_REFUND', 'SESSION_PACKAGE_TUTOR'] },
  { key: 'events', actions: ['EVENT_CREATE', 'EVENT_UPDATE', 'EVENT_PUBLISH', 'EVENT_CANCEL', 'EVENT_DELETE', 'EVENT_REGISTRATION_APPROVE', 'EVENT_REGISTRATION_REJECT', 'EVENT_REMINDER', 'EVENT_SURVEY_REMINDER', 'EVENT_MATERIAL_UPLOAD', 'EVENT_MATERIAL_DELETE', 'EVENT_ATTENDANCE_LINK', 'EVENT_REVIEW_DELETE', 'EVENT_PAYMENT_REFUNDED', 'EVENT_TUTOR_PAYOUT'] },
  { key: 'money', actions: ['TUTOR_PAYOUT_BULK', 'TUTOR_PAYOUT_MARKED', 'PAYMENT_RECONCILE', 'PAYMENT_EXTERNAL_CHARGE', 'FINANCE_ENTRY_CREATE', 'FINANCE_ENTRY_REVERSE', 'FINANCE_SESSION_REFUND', 'FINANCE_PACKAGE_REFUND', 'FINANCE_SETTINGS_UPDATE', 'FINANCE_ACCOUNT_SAVE', 'FINANCE_CATEGORY_SAVE', 'COUPON_CREATE', 'COUPON_UPDATE', 'COUPON_DELETE'] },
  { key: 'catalog', actions: ['COURSE_CREATE', 'COURSE_UPDATE', 'PRICE_UPDATE', 'COURSE_SUGGESTION_APPROVE', 'COURSE_SUGGESTION_REJECT'] },
  { key: 'content', actions: ['MARKETING_PIECE_CREATE', 'MARKETING_PIECE_DELETE', 'MARKETING_POST_PUBLISH', 'MARKETING_POST_AGENDA', 'MARKETING_POST_DELETE', 'MARKETING_PLAN_CREATE', 'MARKETING_PLAN_ENTRY_DELETE', 'NEWS_CREATE', 'NEWS_UPDATE', 'NEWS_DELETE'] },
  { key: 'users', actions: ['USER_DELETE', 'REVIEW_DELETE'] },
  { key: 'integrations', actions: ['INTEGRATION_KEY_CREATE', 'INTEGRATION_KEY_REVOKE'] },
];
const KNOWN_ACTIONS = new Set(ACTION_GROUPS.flatMap((g) => g.actions));

const TONE_GOOD = 'bg-[var(--calico-green-success-soft)] text-[var(--calico-green-success-dark)]';
const TONE_BAD = 'bg-[var(--calico-danger-soft)] text-[var(--calico-danger-strong)]';
const TONE_NEUTRAL = 'bg-[var(--calico-slate-100)] text-[var(--calico-slate-700)]';

/** Colour by what the action did: approvals green, rejections/removals red. */
function actionTone(action) {
  if (/(APPROVE|REINSTATE|PUBLISH|CREATE|CONFIRM)$/.test(action)) return TONE_GOOD;
  if (/(REJECT|SUSPEND|DELETE|CANCEL|REVERSE|REVOKE)$/.test(action)) return TONE_BAD;
  return TONE_NEUTRAL;
}

const PAGE_SIZE = 25;

function useFormatDateTime() {
  const { locale } = useI18n();
  return (value) => {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString(locale === 'en' ? 'en-US' : 'es-ES', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      });
    } catch {
      return '—';
    }
  };
}

/** Compact one-line reading of what the action carried; the full data on hover. */
function PayloadPreview({ payload }) {
  const summary = useMemo(() => {
    if (!payload) return '';
    if (typeof payload === 'string') return payload;
    return Object.entries(payload)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => {
        if (Array.isArray(v))      return `${k}: ${v.length}`;
        if (typeof v === 'object') return `${k}: …`;
        const str = String(v);
        return `${k}: ${str.length > 40 ? `${str.slice(0, 37)}…` : str}`;
      })
      .join(' · ');
  }, [payload]);

  if (!summary) return <span className="text-[var(--calico-slate-400)]">—</span>;
  return (
    <span className="text-xs text-[var(--calico-slate-700)] break-words" title={JSON.stringify(payload, null, 2)}>
      {summary}
    </span>
  );
}

function AuditLogView() {
  const { t } = useI18n();
  const formatDate = useFormatDateTime();
  const [action,  setAction]  = useState('');
  const [from,    setFrom]    = useState('');
  const [to,      setTo]      = useState('');
  const [page,    setPage]    = useState(0);
  const [items,   setItems]   = useState([]);
  const [total,   setTotal]   = useState(0);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await AdminService.listAuditLog({
        action: action || undefined,
        from:   from   || undefined,
        to:     to     || undefined,
        limit:  PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      if (!res.success) throw new Error(res.error || t('admin.audit.loadError'));
      setItems(res.items || []);
      setTotal(res.total ?? 0);
    } catch (e) {
      setError(e.message);
      setItems([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [action, from, to, page, t]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Reset page when filters change.
  useEffect(() => { setPage(0); }, [action, from, to]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-4">

      <div className="flex items-center gap-2">
        <FileClock className="w-5 h-5 text-gray-500" />
        <h2 className="text-lg font-bold text-gray-800">{t('admin.audit.title')}</h2>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <div className="flex items-center gap-1.5 mb-3">
          <Filter className="w-3.5 h-3.5 text-gray-400" />
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            {t('admin.audit.filters.title')}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-medium text-gray-500 block mb-1">{t('admin.audit.filters.action')}</label>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              <option value="">{t('admin.audit.filters.actionAll')}</option>
              {ACTION_GROUPS.map((group) => (
                <optgroup key={group.key} label={t(`admin.audit.groups.${group.key}`)}>
                  {group.actions.map((a) => (
                    <option key={a} value={a}>{t(`admin.audit.actions.${a}`)}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-medium text-gray-500 block mb-1">{t('admin.audit.filters.from')}</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-gray-500 block mb-1">{t('admin.audit.filters.to')}</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <div className="w-7 h-7 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="m-4 bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm text-rose-700">
            {error}
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-500">
            {t('admin.audit.empty')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                  <th className="text-left px-4 py-2 whitespace-nowrap">{t('admin.audit.table.date')}</th>
                  <th className="text-left px-4 py-2">{t('admin.audit.table.admin')}</th>
                  <th className="text-left px-4 py-2">{t('admin.audit.table.action')}</th>
                  <th className="text-left px-4 py-2">{t('admin.audit.table.target')}</th>
                  <th className="text-left px-4 py-2">{t('admin.audit.table.payload')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => (
                  <tr key={entry.id} className="border-t border-gray-100">
                    <td className="px-4 py-3 align-top whitespace-nowrap text-xs text-gray-700">
                      {formatDate(entry.createdAt)}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="text-xs font-medium text-gray-800 truncate max-w-[160px]">
                        {entry.admin?.name || '—'}
                      </p>
                      <p className="text-[11px] text-gray-500 truncate max-w-[160px]">
                        {entry.admin?.email}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${actionTone(entry.action)}`}
                        title={entry.action}
                      >
                        {KNOWN_ACTIONS.has(entry.action) ? t(`admin.audit.actions.${entry.action}`) : entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-gray-700">
                      {entry.targetType && (
                        <p className="font-medium">{entry.targetType}</p>
                      )}
                      {entry.targetId && (
                        <p className="text-[11px] text-gray-500 font-mono break-all">
                          {entry.targetId.length > 24
                            ? `${entry.targetId.slice(0, 8)}…${entry.targetId.slice(-8)}`
                            : entry.targetId}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top max-w-[280px]">
                      <PayloadPreview payload={entry.payload} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination footer */}
        {!loading && !error && items.length > 0 && (
          <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs text-gray-500">
              {t('admin.audit.pagination.page', { page: page + 1, total: totalPages })}
              {' · '}
              {t(
                total === 1 ? 'admin.audit.pagination.entries_one' : 'admin.audit.pagination.entries_other',
                { count: total },
              )}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="p-2 rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="p-2 rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const AUDIT_TABS = ['log', 'integrations'];

/**
 * /home/admin/audit — the system section, in two sub-tabs:
 *   - log:          what every admin did
 *   - integrations: keys of the applications that read Calico's API
 */
function AdminAuditView() {
  const { t } = useI18n();
  const [tab, setTab] = useAdminTab(AUDIT_TABS, 'log');

  return (
    <div className="flex flex-col gap-4">
      <AdminTabs
        ariaLabel={t('admin.shell.nav.audit')}
        active={tab}
        onChange={setTab}
        items={AUDIT_TABS.map((key) => ({ key, label: t(`admin.audit.tabs.${key}`) }))}
      />
      {tab === 'log' ? <AuditLogView /> : <IntegrationsView />}
    </div>
  );
}

export default function AdminAuditPage() {
  return (
    <Suspense fallback={<AdminTabsFallback />}>
      <AdminAuditView />
    </Suspense>
  );
}
