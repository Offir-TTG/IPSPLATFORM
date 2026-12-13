import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Called by IParentingSchool, which owns the CRM tags. Products here keep a
 * copy of each chosen tag's slug, so the website must not rename or delete a
 * tag without this side knowing:
 *
 *   GET  ?slug=x          → { products: [title, ...] } that use the tag
 *   POST { from, to }     → the slug renamed in every product and enrollment
 *                           that has it; { products, enrollments } changed
 *
 * Auth: Authorization: Bearer <CRM_LOOKUP_SECRET> (the same shared secret as
 * /api/admin/customer-lookup).
 */
function authorised(request: NextRequest): NextResponse | null {
  const secret = process.env.CRM_LOOKUP_SECRET;
  if (!secret) return NextResponse.json({ error: 'CRM_LOOKUP_SECRET is not configured' }, { status: 500 });
  if ((request.headers.get('authorization') ?? '') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return null;
}

export async function GET(request: NextRequest) {
  const denied = authorised(request);
  if (denied) return denied;
  const slug = request.nextUrl.searchParams.get('slug')?.trim();
  if (!slug) return NextResponse.json({ error: 'slug is required' }, { status: 400 });
  const db = createAdminClient();
  const { data, error } = await db.from('products').select('title').contains('crm_tag_slugs', [slug]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ products: (data ?? []).map((p) => p.title || 'Untitled product') });
}

export async function POST(request: NextRequest) {
  const denied = authorised(request);
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const from = typeof body?.from === 'string' ? body.from.trim() : '';
  const to = typeof body?.to === 'string' ? body.to.trim() : '';
  if (!from || !to) return NextResponse.json({ error: 'from and to are required' }, { status: 400 });
  if (from === to) return NextResponse.json({ products: 0, enrollments: 0 });

  const db = createAdminClient();
  const rename = (list: string[] | null) => [...new Set((list ?? []).map((s) => (s === from ? to : s)))];
  const counts: Record<string, number> = {};
  for (const table of ['products', 'enrollments'] as const) {
    const { data, error } = await db.from(table).select('id, crm_tag_slugs').contains('crm_tag_slugs', [from]);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const row of data ?? []) {
      const { error: updateError } = await db.from(table).update({ crm_tag_slugs: rename(row.crm_tag_slugs) }).eq('id', row.id);
      if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });
    }
    counts[table] = (data ?? []).length;
  }
  return NextResponse.json(counts);
}
