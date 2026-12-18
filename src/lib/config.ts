/**
 * Where optional providers live, and what happens when they are absent.
 *
 * The static build must run with none of these set. Each one turns on exactly one feature:
 *
 *   VITE_GOOGLE_MAPS_KEY   Street View, Fly Around, Google photoreal 3D, Places/Routes lookups.
 *                          A browser key; restrict it by HTTP referrer and to the Maps JS API.
 *   VITE_PROPERTY_API      Origin of the optional property/AI server (see server/). Empty means
 *                          the app uses the cached static records only and never calls out.
 *
 * Provider secrets (RealEstateAPI key, model keys) live only on that server. They must never
 * appear in a VITE_ variable, because VITE_ variables are compiled into the public bundle.
 */

const env = import.meta.env as Record<string, string | undefined>;

const trim = (value: string | undefined): string => (value ?? "").trim().replace(/\/+$/, "");

export const GOOGLE_MAPS_KEY = trim(env.VITE_GOOGLE_MAPS_KEY);
export const PROPERTY_API = trim(env.VITE_PROPERTY_API);

export const googleAvailable = Boolean(GOOGLE_MAPS_KEY);
export const propertyApiAvailable = Boolean(PROPERTY_API);

/** A provider is only ever called for a committed action, never on map movement. */
export type ProviderStatus = "available" | "unconfigured" | "failed";

export const providerNotes = {
  google: googleAvailable
    ? "Google Maps key present: Street View, Fly Around and 3D are available."
    : "No Google Maps key: Street View, Fly Around and 3D are switched off. Everything else works.",
  propertyApi: propertyApiAvailable
    ? "Property API configured: live listing detail and Ask Snappy are available."
    : "No property API: home panels show the cached dataset only, and Ask Snappy is hidden.",
};
