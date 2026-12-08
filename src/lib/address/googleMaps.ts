// Shared Google Maps Places helpers.
//
// Extracted from the public enrollment wizard so the admin user-edit
// drawer can use the exact same loader + address parser without
// duplicating the script-injection logic.

declare global {
  interface Window {
    google: any;
  }
}

export type GoogleAddressComponent = {
  long_name: string;
  short_name: string;
  types: string[];
};

export type ParsedAddress = {
  address_line1: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  country: string | null;
};

/**
 * Pull the bits we care about out of Google Places' address_components
 * array. Returns null for parts that aren't present (some addresses
 * don't have a postal_code or a sub-locality).
 */
export function parseGoogleAddressComponents(
  components: GoogleAddressComponent[],
): ParsedAddress {
  const findOne = (...types: string[]): GoogleAddressComponent | undefined =>
    components.find((c) => types.some((t) => c.types.includes(t)));

  const streetNumber = findOne('street_number')?.long_name ?? '';
  const route = findOne('route')?.long_name ?? '';
  const line1 = [streetNumber, route].filter(Boolean).join(' ').trim();

  return {
    address_line1: line1 || null,
    city:
      findOne('locality', 'postal_town', 'sublocality_level_1', 'sublocality')
        ?.long_name ?? null,
    region:
      findOne('administrative_area_level_1', 'administrative_area_level_2')
        ?.long_name ?? null,
    postal_code: findOne('postal_code')?.long_name ?? null,
    // Prefer long name ("Israel") over the ISO code ("IL") so the
    // admin CRM list reads naturally.
    country: findOne('country')?.long_name ?? null,
  };
}

/**
 * Idempotently inject the Google Maps JS API (with the places library).
 * Resolves immediately if it's already loaded.
 */
export function loadGoogleMapsScript(apiKey: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && (window as any).google?.maps) {
      resolve();
      return;
    }

    // Don't inject twice if a previous call is still loading.
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-google-maps-loader="1"]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () =>
        reject(new Error('Failed to load Google Maps script')),
      );
      return;
    }

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-google-maps-loader', '1');
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Maps script'));
    document.head.appendChild(script);
  });
}

export type PickedAddress = {
  formatted_address: string;
  /** Same shape as the old Places address_components, for parseGoogleAddressComponents. */
  address_components: GoogleAddressComponent[];
};

/**
 * Address suggestions under an ordinary <input>, from Places API (New).
 *
 * Google's old Autocomplete widget can't be turned on for new Google Cloud
 * projects (it shows "This page can't load Google Maps correctly"), so this
 * asks the new service for suggestions as the person types and shows them in
 * a small list under the field. Picking one calls onPick with the full
 * address. The input keeps its own look and value; typing by hand still works.
 *
 * Call after loadGoogleMapsScript; returns a cleanup function.
 */
/** The address suggestions: Google's old dropdown and our own list. A press inside it is not "outside" a drawer. */
export const ADDRESS_LIST_SELECTOR = '.pac-container, [data-address-suggestions]';

export function attachAddressAutocomplete(input: HTMLInputElement, onPick: (place: PickedAddress) => void): () => void {
  const g = (window as any).google;
  if (!g?.maps) return () => undefined;

  let places: any = null;
  let session: any = null;
  let items: any[] = [];
  let active = -1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let query = 0;

  // Addresses always read left to right, also on a Hebrew page.
  const list = document.createElement('div');
  list.setAttribute('role', 'listbox');
  // Drawers and dialogs (user drawer) treat a press inside ADDRESS_LIST_SELECTOR as
  // inside them, so picking an address isn't a click outside. pointer-events: an
  // open drawer turns clicks off on everything outside it, and the list lives in <body>.
  list.setAttribute('data-address-suggestions', '');
  list.dir = 'ltr';
  list.style.cssText =
    'position:fixed;z-index:9999;pointer-events:auto;display:none;flex-direction:column;background:#fff;border:1px solid #e9e3f1;' +
    'border-radius:14px;box-shadow:0 12px 32px rgba(34,26,46,.14);padding:6px;font-family:inherit;' +
    'color:#221a2e;text-align:left;direction:ltr;max-height:320px;overflow-y:auto';
  document.body.appendChild(list);
  const PIN =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/>' +
    '<circle cx="12" cy="10" r="3"/></svg>';

  const lib = async () => {
    if (places) return places;
    places = g.maps.importLibrary ? await g.maps.importLibrary('places') : g.maps.places;
    return places;
  };
  const place = () => {
    const r = input.getBoundingClientRect();
    list.style.top = `${r.bottom + 4}px`;
    list.style.left = `${r.left}px`;
    list.style.width = `${r.width}px`;
  };
  const hide = () => {
    list.style.display = 'none';
    items = [];
    active = -1;
  };
  const paint = () => {
    list.innerHTML = '';
    items.forEach((s, i) => {
      const p = s.placePrediction;
      // "14 Main Street" in bold, "Yonkers, NY, USA" under it.
      const main = p?.mainText?.text ?? p?.text?.text ?? '';
      const rest = p?.secondaryText?.text ?? '';
      const row = document.createElement('div');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(i === active));
      row.dir = 'ltr';
      row.style.cssText =
        'display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:10px;cursor:pointer;direction:ltr;text-align:left;' +
        (i === active ? 'background:#f1ebf8;' : '');
      const icon = document.createElement('span');
      icon.innerHTML = PIN;
      icon.style.cssText =
        'flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:#f4effa;color:#5b3a8e';
      const words = document.createElement('span');
      words.dir = 'ltr';
      words.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;min-width:0;direction:ltr;text-align:left';
      const b = document.createElement('b');
      b.textContent = main;
      b.style.cssText = 'font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      words.appendChild(b);
      if (rest) {
        const small = document.createElement('span');
        small.textContent = rest;
        small.style.cssText = 'font-size:12.5px;color:#73698a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        words.appendChild(small);
      }
      row.append(icon, words);
      row.addEventListener('mouseenter', () => {
        if (active === i) return;
        active = i;
        paint();
      });
      // mousedown, not click: it runs before the input loses focus.
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        void choose(i);
      });
      list.appendChild(row);
    });
    if (items.length) {
      // Google asks for its name beside suggestions shown without a map.
      const by = document.createElement('div');
      by.textContent = 'Powered by Google';
      by.style.cssText = 'padding:6px 10px 2px;font-size:11px;color:#a59cb8;text-align:right';
      list.appendChild(by);
      place();
      list.style.display = 'flex';
    } else hide();
  };
  const choose = async (i: number) => {
    const s = items[i];
    hide();
    if (!s?.placePrediction) return;
    try {
      const p = s.placePrediction.toPlace();
      await p.fetchFields({ fields: ['formattedAddress', 'addressComponents'] });
      session = null; // a pick ends the session (one billed lookup)
      onPick({
        formatted_address: p.formattedAddress ?? s.placePrediction.text?.text ?? '',
        address_components: (p.addressComponents ?? []).map((c: any) => ({
          long_name: c.longText ?? '',
          short_name: c.shortText ?? '',
          types: c.types ?? [],
        })),
      });
    } catch (err) {
      console.error('[address] could not read the chosen address:', err);
    }
  };
  const suggest = async () => {
    const text = input.value.trim();
    if (text.length < 3) return hide();
    const mine = ++query;
    try {
      const { AutocompleteSuggestion, AutocompleteSessionToken } = await lib();
      session = session ?? new AutocompleteSessionToken();
      const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: text, sessionToken: session });
      if (mine !== query || document.activeElement !== input) return;
      items = (suggestions ?? []).filter((s: any) => s.placePrediction).slice(0, 5);
      active = -1;
      paint();
    } catch (err) {
      console.error('[address] suggestions failed:', err);
      hide();
    }
  };

  const onInput = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void suggest(), 250);
  };
  const onKey = (e: KeyboardEvent) => {
    if (list.style.display === 'none') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      paint();
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      void choose(active);
    } else if (e.key === 'Escape') hide();
  };
  const onBlur = () => setTimeout(hide, 150);
  const onMove = () => list.style.display !== 'none' && place();

  input.setAttribute('autocomplete', 'off');
  // The address field reads left to right too, on a Hebrew page as well.
  input.dir = 'ltr';
  input.style.direction = 'ltr';
  input.style.textAlign = 'left';
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey);
  input.addEventListener('blur', onBlur);
  window.addEventListener('scroll', onMove, true);
  window.addEventListener('resize', onMove);

  return () => {
    if (timer) clearTimeout(timer);
    input.removeEventListener('input', onInput);
    input.removeEventListener('keydown', onKey);
    input.removeEventListener('blur', onBlur);
    window.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
    list.remove();
  };
}
