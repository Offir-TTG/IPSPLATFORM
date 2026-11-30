'use client';

const COLOR = '#6d4aa3';

/** Initials the way the club space writes them: "נ״ב" for Hebrew, "EO" for Latin. */
export function initialsOf(name: string) {
  const letters = name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]);
  return letters.every((l) => /[֐-׿]/.test(l)) ? letters.join('״') : letters.join('').toUpperCase();
}

/** The expert's photo, or their initials on the space colour. */
export function Avatar({ name, url, size }: { name: string; url: string | null; size: number }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden="true"
      className="rounded-full shrink-0 text-white font-rubik font-bold text-center"
      style={{ width: size, height: size, lineHeight: `${size}px`, fontSize: size * 0.32, background: COLOR }}
    >
      {initialsOf(name)}
    </span>
  );
}

