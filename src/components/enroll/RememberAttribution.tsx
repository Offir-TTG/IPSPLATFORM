'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Where an enrolling visitor came from, for the CRM's "Came from".
 *
 * The visitor reaches an enrollment link from an ad or a shared link (with
 * utm_* in the address) or from a page on the website, which adds the
 * visitor's first ad/link and first page to every portal link (ips_landing,
 * ips_referrer, ips_from). The first enrollment page they open is kept for
 * the browser tab (a product link moves on to the enrollment's own page), and
 * sent once to that enrollment, which keeps the first answer it gets.
 */
const KEY = 'ips_enroll_attribution';
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

type Attribution = Partial<Record<(typeof UTM)[number] | 'landing_page' | 'referrer_url' | 'from_page', string>>;

function capture(search: URLSearchParams): Attribution {
  const out: Attribution = {};
  for (const k of UTM) {
    const v = search.get(k)?.trim();
    if (v) out[k] = v.slice(0, 200);
  }
  // The browser's own referrer, unless it's the portal itself.
  let outside = '';
  try {
    if (document.referrer && new URL(document.referrer).origin !== window.location.origin) outside = document.referrer;
  } catch {
    // ignored
  }
  const landing = search.get('ips_landing') || search.get('ips_from') || outside;
  const referrer = search.get('ips_referrer') || (search.get('ips_landing') ? '' : outside);
  const from = search.get('ips_from') || outside;
  if (landing) out.landing_page = landing.slice(0, 1024);
  if (referrer) out.referrer_url = referrer.slice(0, 1024);
  if (from) out.from_page = from.slice(0, 1024);
  return out;
}

export function RememberAttribution() {
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    try {
      let saved: Attribution | null = null;
      const raw = sessionStorage.getItem(KEY);
      if (raw) saved = JSON.parse(raw);
      if (!saved) {
        const now = capture(new URLSearchParams(search.toString()));
        if (Object.keys(now).length === 0) return;
        saved = now;
        sessionStorage.setItem(KEY, JSON.stringify(saved));
      }

      // The enrollment this page is about: /enroll/<token>, or ?token= on the wizard.
      const parts = pathname.split('/').filter(Boolean);
      const token =
        search.get('token') ||
        (parts[0] === 'enroll' && parts.length === 2 && !['product', 'wizard', 'signing-return'].includes(parts[1]) ? parts[1] : null);
      if (!token) return;
      const sentKey = `${KEY}:sent:${token}`;
      if (sessionStorage.getItem(sentKey)) return;
      sessionStorage.setItem(sentKey, '1');
      void fetch(`/api/enrollments/token/${encodeURIComponent(token)}/attribution`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(saved),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Never in the way of enrolling.
    }
  }, [pathname, search]);

  return null;
}
