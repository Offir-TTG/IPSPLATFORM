/**
 * A lecturer's bio is written in the admin's rich-text editor (Users → the
 * user → Bio): paragraphs, headings, bold, italic, strike, lists, quotes,
 * lines and links. The portal shows it the same way, cut down to exactly
 * those tags, never scripts, styles or event handlers. Older bios are plain
 * text: each line becomes a paragraph. Pure functions, safe on the client.
 */

const ALLOWED = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'code', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'hr', 'a']);
const VOID = new Set(['br', 'hr']);

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Empty paragraphs (<p></p>, <p><br></p>, <p>&nbsp;</p>) at the start or end
 *  are dropped, and a run of them inside becomes one. */
function trimEmpty(html: string): string {
  const EMPTY = /<p[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi;
  return html
    .replace(EMPTY, '<p></p>')
    .replace(/(?:<p><\/p>\s*){2,}/g, '<p></p>')
    .replace(/^(?:\s*<p><\/p>)+/, '')
    .replace(/(?:<p><\/p>\s*)+$/, '');
}

/** The bio as safe HTML, ready for dangerouslySetInnerHTML. '' when empty. */
export function richBioHtml(value: string | null | undefined): string {
  const text = (value ?? '').trim();
  if (!text) return '';
  if (!/<\/?[a-z][^>]*>/i.test(text)) {
    return trimEmpty(
      text
        .split(/\r?\n/)
        .map((l) => (l.trim() ? `<p>${escapeHtml(l)}</p>` : '<p></p>'))
        .join(''),
    );
  }
  const withoutBlocks = text.replace(/<(script|style|iframe|object|embed|template)[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  return trimEmpty(withoutBlocks).replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (tag, nameRaw: string, attrs: string) => {
    const name = nameRaw.toLowerCase();
    if (!ALLOWED.has(name)) return '';
    if (tag.startsWith('</')) return VOID.has(name) ? '' : `</${name}>`;
    if (name === 'a') {
      const m = /href\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.exec(attrs);
      const href = m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
      return /^(https?:|mailto:|tel:)/i.test(href) ? `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer">` : '<a>';
    }
    return `<${name}>`;
  });
}

/** Tailwind classes that draw the bio's HTML like the editor does. */
export const RICH_BIO_CLASS =
  '[&_p]:m-0 [&_p]:mb-2 [&_p:last-child]:mb-0 [&_p:empty]:h-[1em] [&_ul]:list-disc [&_ul]:ps-5 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:ps-5 [&_ol]:mb-2 ' +
  '[&_h1]:font-rubik [&_h1]:font-bold [&_h1]:text-lg [&_h1]:text-[#221a2e] [&_h1]:mb-1.5 [&_h2]:font-rubik [&_h2]:font-bold [&_h2]:text-[16px] [&_h2]:text-[#221a2e] [&_h2]:mb-1.5 ' +
  '[&_h3]:font-semibold [&_h3]:text-[#221a2e] [&_h3]:mb-1 [&_h4]:font-semibold [&_h4]:mb-1 [&_strong]:font-semibold [&_strong]:text-[#3b3349] [&_b]:font-semibold ' +
  '[&_blockquote]:border-s-[3px] [&_blockquote]:border-[#d9cfea] [&_blockquote]:ps-3 [&_blockquote]:mb-2 [&_hr]:my-2.5 [&_hr]:border-[#e9e3f1] [&_a]:text-[#5b3a8e] [&_a]:underline';
