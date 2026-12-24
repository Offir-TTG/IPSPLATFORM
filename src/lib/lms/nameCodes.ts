/**
 * Fills the codes of a lesson or meeting name pattern ({n}, {series_name},
 * {date_long} …) for one lesson. Used by the series wizard's preview and by
 * the server when it creates the lessons and their meetings, so the preview
 * shows exactly the names that will be saved.
 *
 * Dates and times are the lesson's wall clock in its own time zone: `day` is
 * "YYYY-MM-DD" and `time` is "HH:mm". Names of days and months are in Hebrew.
 */
export type NameCodeValues = {
  n: number;
  seriesName: string;
  courseName?: string;
  /** "YYYY-MM-DD", the lesson's date in its time zone. */
  day?: string | null;
  /** "HH:mm", the lesson's time in its time zone. */
  time?: string | null;
};

export function fillNameCodes(pattern: string, v: NameCodeValues): string {
  let out = String(pattern ?? '')
    .replace(/\{n\}/g, String(v.n))
    .replace(/\{series_name\}/g, v.seriesName ?? '')
    .replace(/\{course_name\}/g, v.courseName ?? '');

  const day = v.day && /^\d{4}-\d{2}-\d{2}$/.test(v.day) ? v.day : null;
  if (day) {
    const [y, m, d] = day.split('-');
    // Noon UTC of that calendar day, read in UTC: the same day everywhere.
    const at = new Date(`${day}T12:00:00Z`);
    const he = (o: Intl.DateTimeFormatOptions) => at.toLocaleDateString('he-IL', { ...o, timeZone: 'UTC' });
    out = out
      .replace(/\{date_short\}/g, he({ day: '2-digit', month: '2-digit' }))
      .replace(/\{date_long\}/g, he({ weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }))
      .replace(/\{date\}/g, day)
      .replace(/\{dd\}/g, d)
      .replace(/\{mm\}/g, m)
      .replace(/\{day\}/g, he({ weekday: 'long' }))
      .replace(/\{month\}/g, he({ month: 'long' }))
      .replace(/\{year\}/g, y);
  }

  const time = v.time && /^\d{1,2}:\d{2}/.test(v.time) ? v.time.slice(0, 5) : null;
  if (time) {
    const [hh, mm] = time.split(':').map(Number);
    out = out
      .replace(/\{time_12h\}/g, `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`)
      .replace(/\{time\}/g, `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
  }
  return out;
}
