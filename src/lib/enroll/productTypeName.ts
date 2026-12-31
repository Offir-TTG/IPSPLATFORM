/**
 * A product type in words, for emails (e.g. the invitation's {{productType}}).
 * The stored value is an English code ("program"); clients read Hebrew.
 */
const NAMES: Record<string, { he: string; en: string }> = {
  program: { he: 'תוכנית', en: 'Program' },
  course: { he: 'קורס', en: 'Course' },
  lecture: { he: 'הרצאה', en: 'Lecture' },
  workshop: { he: 'סדנה', en: 'Workshop' },
  webinar: { he: 'וובינר', en: 'Webinar' },
  session: { he: 'מפגש', en: 'Session' },
  session_pack: { he: 'חבילת מפגשים', en: 'Session pack' },
  bundle: { he: 'חבילה', en: 'Bundle' },
  custom: { he: 'מוצר', en: 'Product' },
};

export function productTypeName(type: string | null | undefined, language: string | null | undefined): string {
  const key = type || 'course';
  const names = NAMES[key];
  if (!names) return key;
  return language === 'en' ? names.en : names.he;
}
