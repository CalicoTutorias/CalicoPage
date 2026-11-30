'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Images, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MarketingPostService } from '../../../services/core/MarketingPostService';
import { useI18n } from '../../../../lib/i18n';
import routes from '../../../../routes';

// A calendar day ('YYYY-MM-DD') at local noon, so no timezone shifts it to the day before.
const dayToDate = (day) => new Date(`${day}T12:00:00`);

/**
 * Library of Instagram posts published from the content-creator tool.
 * Posts are created locally (never here) — this page is for reviewing and
 * downloading them, typically from a phone right before uploading to Instagram.
 * The list is one row per piece and loads no images (previews live in the
 * detail): its name, kind, when it was created, its planned publication date
 * and whether someone already marked it as published on Instagram.
 */
export default function AdminPostsPage() {
  const { t, formatDate } = useI18n();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // State is only set inside the promise callback (never synchronously in the effect).
  const fetchPosts = useCallback(() => MarketingPostService.listPosts().then(({ success, posts: items }) => {
    if (success) {
      setPosts(items);
      setError(null);
    } else {
      setError(t('admin.posts.errors.load'));
    }
    setLoading(false);
  }), [t]);

  useEffect(() => { fetchPosts(); }, [fetchPosts]);

  const refresh = () => {
    setLoading(true);
    fetchPosts();
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-gray-800">{t('admin.posts.title')}</h2>
          <p className="text-xs text-gray-500">{t('admin.posts.subtitle')}</p>
        </div>
        <Button variant="outline" size="sm" className="self-start sm:self-auto" onClick={refresh} disabled={loading}>
          <RefreshCw />
          {t('admin.posts.actions.refresh')}
        </Button>
      </div>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">{t('common.loading')}</p>
      ) : posts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-12 text-center text-gray-500">
          <Images className="w-8 h-8 text-gray-300" />
          <p className="text-sm">{t('admin.posts.empty')}</p>
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--calico-slate-100)] rounded-[var(--radius-xl)] border border-[var(--calico-slate-200)] bg-white overflow-hidden">
          {posts.map((post) => {
            const typeKey = post.format ? `admin.posts.formats.${post.format}` : post.kind ? `admin.posts.kinds.${post.kind}` : null;
            return (
              <li key={post.slug}>
                <Link
                  href={routes.ADMIN_POST_DETAIL(post.slug)}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-[var(--calico-orange-soft)] transition"
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    <span className="text-sm font-semibold text-[var(--calico-ink)] break-words">{post.title}</span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--calico-body-muted)]">
                      {typeKey && (
                        <span className="font-semibold px-2 py-0.5 rounded-full bg-[var(--calico-orange-soft)] text-[var(--calico-orange-text)]">
                          {t(typeKey)}
                        </span>
                      )}
                      {post.createdAt && (
                        <span>{t('admin.posts.agenda.created', { date: formatDate(post.createdAt, { dateStyle: 'medium' }) })}</span>
                      )}
                      <span>
                        {post.plannedFor
                          ? t('admin.posts.agenda.plannedShort', { date: formatDate(dayToDate(post.plannedFor), { dateStyle: 'medium' }) })
                          : t('admin.posts.agenda.noDate')}
                      </span>
                      <span
                        className={`font-semibold px-2 py-0.5 rounded-full ${post.instagramPublishedAt
                          ? 'bg-[var(--calico-green-success-soft)] text-[var(--calico-green-success-dark)]'
                          : 'bg-[var(--calico-slate-100)] text-[var(--calico-slate-500)]'}`}
                      >
                        {t(post.instagramPublishedAt ? 'admin.posts.agenda.onInstagram' : 'admin.posts.agenda.notOnInstagram')}
                      </span>
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0 text-[var(--calico-slate-400)]" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
