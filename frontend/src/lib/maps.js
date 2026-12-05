import { importLibrary, setOptions } from "@googlemaps/js-api-loader";

export const MAP_ID = import.meta.env.VITE_GOOGLE_MAP_ID || "DEMO_MAP_ID";
// Without your location (not shared yet, or refused): central Bengaluru, zoomed out to the city.
export const DEFAULT_CENTER = { lat: 12.9716, lng: 77.5946 };
export const DEFAULT_ZOOM = 12;

let configured = false;

/** Loads the Maps JavaScript API (Places API (New) and advanced markers). */
export async function loadMaps() {
  if (!configured) {
    setOptions({ key: import.meta.env.VITE_GOOGLE_MAPS_API_KEY, v: "weekly" });
    configured = true;
  }
  const [core, maps, marker, places] = await Promise.all([
    importLibrary("core"),
    importLibrary("maps"),
    importLibrary("marker"),
    importLibrary("places"),
  ]);
  return { core, maps, marker, places };
}

export const PLACE_FIELDS = ["id", "displayName", "formattedAddress", "location", "viewport"];

/** A Google Place (Places API (New)) as the app's plain object. */
export const fromPlace = (place) => ({
  placeId: place.id,
  name: place.displayName ?? "",
  address: place.formattedAddress ?? "",
  location: place.location ? { lat: place.location.lat(), lng: place.location.lng() } : null,
});

/** Radius (km) that covers the visible map, capped at the API's 25 km. */
export function visibleRadiusKm(map) {
  const bounds = map.getBounds();
  if (!bounds) return 2;
  const c = bounds.getCenter();
  const ne = bounds.getNorthEast();
  const toRad = (d) => (d * Math.PI) / 180;
  const a =
    Math.sin(toRad(ne.lat() - c.lat()) / 2) ** 2 +
    Math.cos(toRad(c.lat())) * Math.cos(toRad(ne.lat())) * Math.sin(toRad(ne.lng() - c.lng()) / 2) ** 2;
  return Math.min(25, Math.max(0.5, 6371 * 2 * Math.asin(Math.sqrt(a))));
}
