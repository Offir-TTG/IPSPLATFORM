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
export function attachAddressAutocomplete(input: HTMLInputElement, onPick: (place: PickedAddress) => void): () => void {
  const g = (window as any).google;
  if (!g?.maps) return () => undefined;

  let places: any = null;
  let session: any = null;
  let items: any[] = [];
  let active = -1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let query = 0;

  const list = document.createElement('div');
  list.setAttribute('role', 'listbox');
  list.style.cssText =
    'position:fixed;z-index:9999;display:none;background:#fff;border:1px solid #e9e3f1;border-radius:10px;' +
    'box-shadow:0 8px 24px rgba(34,26,46,.12);overflow:hidden;font-size:14px;color:#221a2e;max-height:260px;overflow-y:auto';
  document.body.appendChild(list);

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
      const row = document.createElement('div');
      row.setAttribute('role', 'option');
      row.textContent = s.placePrediction?.text?.text ?? '';
      row.dir = 'auto';
      row.style.cssText = `padding:9px 12px;cursor:pointer;${i === active ? 'background:#f1ebf8;' : ''}`;
      // mousedown, not click: it runs before the input loses focus.
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        void choose(i);
      });
      list.appendChild(row);
    });
    if (items.length) {
      place();
      list.style.display = 'block';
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
    if (list.style.display !== 'block') return;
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
  const onMove = () => list.style.display === 'block' && place();

  input.setAttribute('autocomplete', 'off');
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
