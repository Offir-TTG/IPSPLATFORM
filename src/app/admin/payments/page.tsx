'use client';

export const dynamic = 'force-dynamic';

import { AdminLayout } from '@/components/admin/AdminLayout';
import { InsightsView } from '@/components/admin/insights/InsightsView';

/**
 * Payments home: the Money center ("מרכז הנתונים"). Today, explore, products,
 * clients (with every purchase and money movement), collections, coaching
 * and money settings, with every money action of the Payments pages. The
 * older pages (Payments, Disputes, Reports, Plans, PDF template, Keap
 * history) are linked from the money settings tab.
 */
export default function PaymentsPage() {
  return (
    <AdminLayout>
      <InsightsView />
    </AdminLayout>
  );
}
