import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { orgs } from "../lib/api.js";
import { DEFAULT_CENTER, DEFAULT_ZOOM, MAP_ID, PLACE_FIELDS, fromPlace, loadMaps, visibleRadiusKm } from "../lib/maps.js";
import { formatRating } from "../lib/format.js";
import { CloseIcon, ShieldIcon } from "./Icons.jsx";
import { LogoMark } from "./Logo.jsx";
import SearchBox from "./SearchBox.jsx";
import { MenuButton } from "./TopBar.jsx";

const NAMES_FROM_ZOOM = 16; // below this, chips show only the rating (name on hover or when selected)
const TRUST_KEY = "starstone:trust-collapsed";
const LOCATE_SVG =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';

const shortName = (name) => (name.length > 24 ? name.slice(0, 22).trimEnd() + "…" : name);

function chipElement(org) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "map-chip";
  fillChip(el, org);
  return el;
}

function fillChip(el, org) {
  const score = document.createElement("span");
  score.className = "map-chip-score";
  score.textContent = org.ratingCount ? `★ ${formatRating(org.ratingAverage)}` : "New";
  const name = document.createElement("span");
  name.className = "map-chip-name";
  name.textContent = shortName(org.name);
  el.replaceChildren(score, name);
  el.setAttribute("aria-label", `${org.name}, ${org.ratingCount ? `rated ${formatRating(org.ratingAverage)}` : "no reviews yet"}`);
}

const orgLocation = (org) => ({ lat: Number(org.loc_lat), lng: Number(org.loc_long) });

/** "Why you can trust these reviews", collapsible; the choice is remembered. */
function TrustCard() {
  const [collapsed, setCollapsed] = useState(() => {
    const saved = localStorage.getItem(TRUST_KEY);
    if (saved !== null) return saved === "1";
    return window.matchMedia?.("(max-width: 900px)").matches ?? false; // phones start collapsed
  });
  const toggle = (value) => {
    setCollapsed(value);
    localStorage.setItem(TRUST_KEY, value ? "1" : "0");
  };
  if (collapsed) {
    return (
      <button type="button" className="map-trust-pill" onClick={() => toggle(false)} aria-expanded="false">
        <ShieldIcon size={18} />
        Why trust these reviews?
      </button>
    );
  }
  return (
    <aside className="map-trust" aria-label="Why you can trust these reviews">
      <ShieldIcon />
      <div>
        <h2>Why you can trust these reviews</h2>
        <p>Every review is recorded on a public blockchain the moment it's posted. Nobody, including us or the place itself, can edit or delete it. Rule-breaking content can be hidden, and <Link to="/moderation">every decision is public</Link>.</p>
      </div>
      <button type="button" className="map-trust-close" aria-label="Hide this" aria-expanded="true" onClick={() => toggle(true)}>
        <CloseIcon />
      </button>
    </aside>
  );
}

/**
 * The map. It stays mounted while the right-hand panel changes (see MapLayout).
 * - Rating chips for places we know (/org/nearby), refreshed as you pan.
 * - Google's place search and point-of-interest clicks call onSelect({ orgID?, placeId, name, address, location }).
 * - `focus` = { center, zoom } pans there when it changes; `selectedOrgId` highlights a chip.
 */
export default function MapPanel({ focus, selectedOrgId, selectedPlace, onSelect, onNearby, locateOnLoad = false, colorScheme = "light" }) {
  const canvasRef = useRef(null);
  const mapRef = useRef(null);
  const libsRef = useRef(null);
  const chipsRef = useRef(new Map()); // orgID -> { marker, el, org }
  const dotRef = useRef(null);
  const meRef = useRef(null);
  const locateRef = useRef(() => {});
  const latest = useRef({});
  const [error, setError] = useState(null);
  const [placesLib, setPlacesLib] = useState(null);
  latest.current = { onSelect, onNearby, selectedOrgId, focus };

  useEffect(() => {
    let cancelled = false;
    const listeners = [];
    let idleTimer;

    (async () => {
      let libs;
      try {
        libs = await loadMaps();
      } catch (err) {
        console.error("Maps failed to load:", err);
        if (!cancelled) setError("The map couldn't load. Check your connection and refresh the page.");
        return;
      }
      if (cancelled) return;
      libsRef.current = libs;
      setPlacesLib(libs.places);
      const { core, maps, marker, places } = libs;
      const behaviors = marker.CollisionBehavior ?? core.CollisionBehavior ?? {};
      const collision = behaviors.REQUIRED_AND_HIDES_OPTIONAL ?? "REQUIRED_AND_HIDES_OPTIONAL";
      const yieldWhenCrowded = behaviors.OPTIONAL_AND_HIDES_LOWER_PRIORITY ?? "OPTIONAL_AND_HIDES_LOWER_PRIORITY";

      const map = new maps.Map(canvasRef.current, {
        // The panel may have set a target while the map was loading: start there.
        center: latest.current.focus?.center ?? DEFAULT_CENTER,
        zoom: latest.current.focus?.zoom ?? DEFAULT_ZOOM,
        mapId: MAP_ID,
        // Set once per map: MapLayout recreates the map when the theme changes.
        colorScheme: colorScheme === "dark" ? core.ColorScheme.DARK : core.ColorScheme.LIGHT,
        disableDefaultUI: true,
        zoomControl: true,
        zoomControlOptions: { position: core.ControlPosition.RIGHT_BOTTOM },
        clickableIcons: true,
        gestureHandling: "greedy",
      });
      mapRef.current = map;

      // "Show my location" as a map control, so Google stacks it with the zoom buttons.
      const locateButton = document.createElement("button");
      locateButton.type = "button";
      locateButton.className = "map-control";
      locateButton.title = "Show my location";
      locateButton.setAttribute("aria-label", "Show my location");
      locateButton.innerHTML = LOCATE_SVG;
      locateButton.addEventListener("click", () => locateRef.current(true));
      map.controls[core.ControlPosition.RIGHT_BOTTOM].push(locateButton);

      // Names on chips only when zoomed in enough to read them.
      const syncCompact = () => canvasRef.current?.classList.toggle("is-compact", (map.getZoom() ?? 15) < NAMES_FROM_ZOOM);
      syncCompact();
      listeners.push(map.addListener("zoom_changed", syncCompact));

      const refresh = async () => {
        const c = map.getCenter();
        if (!c) return;
        let list;
        try {
          list = await orgs.nearby(c.lat(), c.lng(), Math.round(visibleRadiusKm(map) * 10) / 10);
        } catch {
          return; // chips are a nice-to-have; keep what we have
        }
        if (cancelled) return;
        const seen = new Set();
        const selected = latest.current.selectedOrgId;
        for (const org of list) {
          seen.add(org.orgID);
          const known = chipsRef.current.get(org.orgID);
          if (known) {
            if (known.org.ratingAverage !== org.ratingAverage || known.org.ratingCount !== org.ratingCount) {
              fillChip(known.el, org);
              known.org = org;
            }
            continue;
          }
          const el = chipElement(org);
          el.classList.toggle("is-selected", org.orgID === selected);
          const m = new marker.AdvancedMarkerElement({
            map,
            position: orgLocation(org),
            content: el,
            // No `title`: browsers show it as a tooltip next to our own name label. The chip has an aria-label.
            zIndex: org.orgID === selected ? 10 : 1,
            // Our chip carries the place's name, so Google's own label for it can step aside.
            // Rated places always show; places nobody has reviewed yet give way when crowded.
            collisionBehavior: org.ratingCount ? collision : yieldWhenCrowded,
            gmpClickable: true,
          });
          m.addEventListener("gmp-click", () =>
            latest.current.onSelect?.({ orgID: org.orgID, placeId: org.placeID, name: org.name, address: org.address, location: orgLocation(org) })
          );
          chipsRef.current.set(org.orgID, { marker: m, el, org });
        }
        for (const [id, { marker: m }] of chipsRef.current) {
          if (!seen.has(id) && id !== latest.current.selectedOrgId) {
            m.map = null;
            chipsRef.current.delete(id);
          }
        }
        latest.current.onNearby?.(list);
      };
      listeners.push(
        map.addListener("idle", () => {
          clearTimeout(idleTimer);
          idleTimer = setTimeout(refresh, 300);
        })
      );

      listeners.push(
        map.addListener("click", async (event) => {
          if (!event.placeId) return;
          event.stop(); // no default Google info window
          try {
            const place = new places.Place({ id: event.placeId });
            await place.fetchFields({ fields: PLACE_FIELDS });
            latest.current.onSelect?.(fromPlace(place));
          } catch (err) {
            console.warn("Couldn't load that place:", err);
          }
        })
      );

      if (locateOnLoad && !latest.current.focus?.center) locateRef.current(false);
    })();

    return () => {
      cancelled = true;
      clearTimeout(idleTimer);
      listeners.forEach((l) => l.remove());
      for (const { marker: m } of chipsRef.current.values()) m.map = null;
      chipsRef.current.clear();
      if (dotRef.current) dotRef.current.map = null;
      if (meRef.current) meRef.current.map = null;
    };
    // Created once; later changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Search: bias suggestions to the visible map; a pick moves the map there and selects it.
  const getBias = useCallback(() => mapRef.current?.getBounds() ?? undefined, []);
  const onPick = useCallback(async (prediction) => {
    try {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: PLACE_FIELDS });
      const map = mapRef.current;
      if (place.viewport) map?.fitBounds(place.viewport);
      else if (place.location) {
        map?.setCenter(place.location);
        map?.setZoom(17);
      }
      latest.current.onSelect?.(fromPlace(place));
    } catch (err) {
      console.warn("Couldn't open that place:", err);
      setError("Couldn't open that place. Please try again.");
    }
  }, []);

  // Shows where you are (a blue dot) and moves the map there.
  locateRef.current = (explicit) => {
    if (!navigator.geolocation) {
      if (explicit) setError("Your browser can't share your location.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const map = mapRef.current;
        const libs = libsRef.current;
        if (!map || !libs) return;
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!meRef.current) {
          const el = document.createElement("span");
          el.className = "map-me";
          meRef.current = new libs.marker.AdvancedMarkerElement({ map, position: here, content: el, title: "Your location", zIndex: 5 });
        } else {
          meRef.current.position = here;
        }
        map.panTo(here);
        if ((map.getZoom() ?? 0) < 15) map.setZoom(15);
      },
      () => explicit && setError("We couldn't get your location. Check your browser's location permission."),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }
    );
  };

  // Follow the panel: pan to the place being shown.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus?.center) return;
    map.panTo(focus.center);
    if (focus.zoom && (map.getZoom() ?? 0) < focus.zoom - 1) map.setZoom(focus.zoom);
  }, [focus?.center?.lat, focus?.center?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlight the selected chip.
  useEffect(() => {
    for (const [id, { el, marker: m }] of chipsRef.current) {
      el.classList.toggle("is-selected", id === selectedOrgId);
      m.zIndex = id === selectedOrgId ? 10 : 1;
    }
  }, [selectedOrgId]);

  // A selected place we have no page for yet gets a plain dot.
  useEffect(() => {
    const libs = libsRef.current;
    if (dotRef.current) dotRef.current.map = null;
    dotRef.current = null;
    if (!libs || !mapRef.current || !selectedPlace?.location || selectedPlace.orgID) return;
    const el = document.createElement("span");
    el.className = "map-dot";
    dotRef.current = new libs.marker.AdvancedMarkerElement({
      map: mapRef.current,
      position: selectedPlace.location,
      content: el,
      title: selectedPlace.name,
      zIndex: 20,
    });
  }, [selectedPlace]);

  // Clear a location error after a few seconds.
  useEffect(() => {
    if (!error || !mapRef.current) return;
    const t = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(t);
  }, [error]);

  return (
    <div className="atlas-map">
      <div ref={canvasRef} className="map-canvas" aria-label="Map of places" />
      {error && <div className={mapRef.current ? "map-toast" : "map-error"} role="alert">{error}</div>}
      <div className="map-top">
        <Link to="/" className="brand-pill" aria-label="Starstone home">
          <LogoMark size={28} onDark />
          <span>Starstone</span>
        </Link>
        <div className="map-search">
          <SearchBox places={placesLib} getBias={getBias} onPick={onPick} />
        </div>
        <MenuButton className="menu-button menu-button-map" />
      </div>
      <TrustCard />
    </div>
  );
}
