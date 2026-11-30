import 'server-only';
import { createAdminClient } from '@/lib/supabase/server';

/**
 * The client's own expert space. The directory lives in IParentingSchool,
 * so everything here is asked from there, as the signed-in user's person.
 */

export type ExpertDraft = {
  photo_url: string | null;
  email: string;
  phone: string | null;
  whatsapp: string | null;
  website_url: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
  age_groups: string[];
  category_ids: string[];
  specialty_ids: string[];
  he: { name: string | null; title: string | null; bio: string | null };
  en: { name: string | null; title: string | null; bio: string | null };
};

export type ExpertState =
  | { kind: 'live' }
  | { kind: 'pending'; submittedAt: string; draft: ExpertDraft }
  | { kind: 'returned'; decidedAt: string; note: string | null; draft: ExpertDraft }
  | { kind: 'approved'; decidedAt: string };

export type ExpertOption = { id: string; he: string; en: string };

export type ExpertEnquiry = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  message: string | null;
  created_at: string;
  isNew: boolean;
};

export type ExpertSpace = {
  live: ExpertDraft;
  state: ExpertState;
  isPublished: boolean;
  canEdit: boolean;
  publicUrl: string | null;
  taxonomies: { categories: ExpertOption[]; specialties: ExpertOption[] };
  views: { total: number; thisMonth: number; months: { key: string; count: number }[] };
  enquiries: ExpertEnquiry[];
  newEnquiries: number;
  enquiriesThisMonth: number;
};

export type ExpertSummary = {
  name: string;
  photoUrl: string | null;
  state: ExpertState['kind'];
  /** The school's note, when the changes were sent back. */
  note?: string | null;
  isPublished: boolean;
  canEdit: boolean;
  needsSetup: boolean;
  newEnquiries: number;
  viewsThisMonth: number;
};

function peer() {
  const base = (process.env.IPARENTING_URL ?? process.env.NEXT_PUBLIC_IPARENTING_URL ?? '').replace(/\/+$/, '');
  const secret = process.env.CRM_LOOKUP_SECRET ?? '';
  return base && secret ? { base, secret } : null;
}

/** The user's person id and email, to find them in the directory. */
export async function personOf(userId: string): Promise<{ personId: string | null; email: string | null }> {
  const { data } = await createAdminClient().from('users').select('person_id, email').eq('id', userId).maybeSingle();
  return { personId: (data?.person_id as string | null) ?? null, email: (data?.email as string | null) ?? null };
}

/** One call to the school's expert endpoint. */
export async function askSchool<T>(
  action: 'summary' | 'space' | 'submit' | 'seen',
  userId: string,
  extra: Record<string, unknown> = {},
  timeoutMs = 8000,
): Promise<{ ok: true; data: T } | { ok: false; status: number; data: Record<string, unknown> | null }> {
  const p = peer();
  if (!p) return { ok: false, status: 503, data: null };
  const who = await personOf(userId);
  if (!who.personId && !who.email) return { ok: false, status: 404, data: null };
  try {
    const res = await fetch(`${p.base}/api/admin/experts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${p.secret}` },
      body: JSON.stringify({ action, person_id: who.personId, email: who.email, ...extra }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) return { ok: false, status: res.status, data: json };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, status: 504, data: null };
  }
}

/** For the home page: is this client an expert, and the few numbers. Quick, never throws. */
export async function loadExpertSummary(userId: string): Promise<ExpertSummary | null> {
  const r = await askSchool<{ expert: ExpertSummary | null }>('summary', userId, {}, 2500);
  return r.ok ? r.data.expert : null;
}

/** Everything the expert space shows; null when the client isn't an expert. */
export async function loadExpertSpace(userId: string): Promise<ExpertSpace | null | 'unavailable'> {
  const r = await askSchool<{ expert: ExpertSpace | null }>('space', userId);
  if (!r.ok) return 'unavailable';
  return r.data.expert;
}

/** Forwards a new photo to the school; returns its URL. */
export async function uploadExpertPhoto(userId: string, file: File): Promise<{ url: string } | { error: string }> {
  const p = peer();
  if (!p) return { error: 'החיבור לאתר לא מוגדר.' };
  const who = await personOf(userId);
  const form = new FormData();
  form.set('file', file);
  if (who.personId) form.set('person_id', who.personId);
  if (who.email) form.set('email', who.email);
  try {
    const res = await fetch(`${p.base}/api/admin/experts/photo`, {
      method: 'POST',
      headers: { authorization: `Bearer ${p.secret}` },
      body: form,
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    });
    const json = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (!res.ok || !json?.url) return { error: json?.error || 'ההעלאה לא הצליחה. נסו שוב.' };
    return { url: json.url };
  } catch {
    return { error: 'ההעלאה לא הצליחה. נסו שוב.' };
  }
}
