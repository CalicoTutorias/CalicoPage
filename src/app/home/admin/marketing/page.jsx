'use client';

import { Suspense } from 'react';
import { useI18n } from '@/lib/i18n';
import AdminTabs, { AdminTabsFallback, useAdminTab } from '../_components/AdminTabs';
import PostsView from './_components/PostsView';
import CouponsView from './_components/CouponsView';
import NewsView from './_components/NewsView';
import { INK, MUTED } from '../eventos/_components/ui';

const MARKETING_TABS = ['posts', 'coupons', 'news'];

/**
 * /home/admin/marketing — lo que se usa para atraer estudiantes, en tres
 * sub-pestañas (antes tres entradas del menú):
 *   - posts:   piezas de redes sociales (su detalle sigue en /home/admin/posts/[slug])
 *   - coupons: cupones de descuento
 *   - news:    noticias y anuncios de la app
 */
function AdminMarketingView() {
  const { t } = useI18n();
  const [tab, setTab] = useAdminTab(MARKETING_TABS, 'posts');

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className={`text-lg font-bold ${INK}`}>{t('admin.marketing.title')}</h2>
        <p className={`text-xs ${MUTED}`}>{t('admin.marketing.subtitle')}</p>
      </div>
      <AdminTabs
        ariaLabel={t('admin.marketing.title')}
        active={tab}
        onChange={setTab}
        items={MARKETING_TABS.map((key) => ({ key, label: t(`admin.marketing.tabs.${key}`) }))}
      />
      {tab === 'posts' && <PostsView />}
      {tab === 'coupons' && <CouponsView />}
      {tab === 'news' && <NewsView />}
    </div>
  );
}

export default function AdminMarketingPage() {
  return (
    <Suspense fallback={<AdminTabsFallback />}>
      <AdminMarketingView />
    </Suspense>
  );
}
