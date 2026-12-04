import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { orgs } from "../lib/api.js";
import { DEFAULT_CENTER, MAP_ID, PLACE_FIELDS, fromPlace, loadMaps, visibleRadiusKm } from "../lib/maps.js";
import { formatRating } from "../lib/format.js";
import { LocateIcon, ShieldIcon } from "./Icons.jsx";
import { LogoMark } from "./Logo.jsx";

/**
 * The left-hand map: rating chips for places we know (from /org/nearby, refreshed as you pan),
 * Google's place search, and point-of-interest clicks. Selecting anything calls
 * onSelect({ orgID?, placeId, name, address, location }).
 */
export default function MapPanel({
  center,
  zoom = 15,
  selectedOrgId,
  selectedPlace,
  onSelect,
  onNearby,
  locate = false,
  search = true,
  trust = true,
}) {
  const canvasRef = useRef(null);
  const searchRef = useRef(null);
  const mapRef = useRef(null);
  const libsRef = useRef(null);
  const chipsRef = useRef(new Map()); // orgID -> { marker, el, org }
  const dotRef = useRef(null);
  const onSelectRef = useRef(onSelect);
  const onNearbyRef = useRef(onNearby);
  const selectedRef = useRef(selectedOrgId);
  const [error, setError] = useState(null);
  onSelectRef.current = onSelect;
  onNearbyRef.current = onNearby;
  selectedRef.current = selectedOrgId;

  // Create the map, search box and listeners once.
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
      const { maps, marker, places } = libs;

      const map = new maps.Map(canvasRef.current, {
        center: center ?? DEFAULT_CENTER,
        zoom,
        mapId: MAP_ID,
        disableDefaultUI: true,
        zoomControl: true,
        clickableIcons: true,
      });
      mapRef.current = map;

      const chip = (org) => {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "map-chip";
        el.textContent = org.ratingCount ? `★ ${formatRating(org.ratingAverage)}` : "New";
        el.setAttribute("aria-label", `${org.name}, ${org.ratingCount ? `rated ${formatRating(org.ratingAverage)}` : "no reviews yet"}`);
        return el;
      };

      // Rating chips for places in view, refreshed when the map settles.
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
        for (const org of list) {
          seen.add(org.orgID);
          if (chipsRef.current.has(org.orgID)) continue;
          const el = chip(org);
          el.classList.toggle("is-selected", org.orgID === selectedRef.current);
          const m = new marker.AdvancedMarkerElement({
            map,
            position: { lat: Number(org.loc_lat), lng: Number(org.loc_long) },
            content: el,
            title: org.name,
            zIndex: org.orgID === selectedRef.current ? 10 : 1,
          });
          m.addListener("click", () =>
            onSelectRef.current?.({
              orgID: org.orgID,
              placeId: org.placeID,
              name: org.name,
              address: org.address,
              location: { lat: Number(org.loc_lat), lng: Number(org.loc_long) },
            })
          );
          chipsRef.current.set(org.orgID, { marker: m, el, org });
        }
        for (const [id, { marker: m }] of chipsRef.current) {
          if (!seen.has(id) && id !== selectedRef.current) {
            m.map = null;
            chipsRef.current.delete(id);
          }
        }
        onNearbyRef.current?.(list);
      };
      listeners.push(
        map.addListener("idle", () => {
          clearTimeout(idleTimer);
          idleTimer = setTimeout(refresh, 350);
        })
      );

      // Clicking a point of interest selects that place.
      listeners.push(
        map.addListener("click", async (event) => {
          if (!event.placeId) return;
          event.stop(); // no default Google info window
          try {
            const place = new places.Place({ id: event.placeId });
            await place.fetchFields({ fields: PLACE_FIELDS });
            onSelectRef.current?.(fromPlace(place));
          } catch (err) {
            console.warn("Couldn't load that place:", err);
          }
        })
      );

      // Google's place search box.
      if (search && searchRef.current) {
        const box = new places.PlaceAutocompleteElement();
        box.setAttribute("placeholder", "Search for a place");
        searchRef.current.replaceChildren(box);
        const picked = async (placeOrPrediction) => {
          if (!placeOrPrediction) return;
          const place = typeof placeOrPrediction.toPlace === "function" ? placeOrPrediction.toPlace() : placeOrPrediction;
          await place.fetchFields({ fields: PLACE_FIELDS });
          if (place.viewport) map.fitBounds(place.viewport);
          else if (place.location) {
            map.setCenter(place.location);
            map.setZoom(17);
          }
          onSelectRef.current?.(fromPlace(place));
        };
        box.addEventListener("gmp-select", (e) => picked(e.placePrediction));
        box.addEventListener("gmp-placeselect", (e) => picked(e.place)); // older event name
      }

      if (locate) locateMe(false);
    })();

    return () => {
      cancelled = true;
      clearTimeout(idleTimer);
      listeners.forEach((l) => l.remove());
      for (const { marker: m } of chipsRef.current.values()) m.map = null;
      chipsRef.current.clear();
      if (dotRef.current) dotRef.current.map = null;
      searchRef.current?.replaceChildren();
    };
    // Created once; later center/selection changes are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow a new target location (e.g. navigating between places).
  useEffect(() => {
    if (mapRef.current && center) mapRef.current.panTo(center);
  }, [center?.lat, center?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlight the selected chip.
  useEffect(() => {
    for (const [id, { el, marker: m }] of chipsRef.current) {
      el.classList.toggle("is-selected", id === selectedOrgId);
      m.zIndex = id === selectedOrgId ? 10 : 1;
    }
  }, [selectedOrgId]);

  // A selected place we have no reviews for gets a plain dot.
  useEffect(() => {
    const libs = libsRef.current;
    if (dotRef.current) dotRef.current.map = null;
    dotRef.current = null;
    if (!libs || !mapRef.current || !selectedPlace?.location || selectedPlace.orgID) return;
    const el = document.createElement("span");
    el.className = "map-dot is-selected";
    dotRef.current = new libs.marker.AdvancedMarkerElement({
      map: mapRef.current,
      position: selectedPlace.location,
      content: el,
      title: selectedPlace.name,
      zIndex: 20,
    });
  }, [selectedPlace]);

  function locateMe(explicit = true) {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        mapRef.current?.panTo({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        mapRef.current?.setZoom(15);
      },
      () => explicit && setError("We couldn't get your location. Check your browser's location permission."),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }
    );
  }

  return (
    <div className="atlas-map">
      <div ref={canvasRef} className="map-canvas" aria-label="Map of places" />
      {error && <div className="map-error" role="alert">{error}</div>}
      <div className="map-top">
        <Link to="/" className="brand-pill" aria-label="Starstone home">
          <LogoMark size={28} onDark />
          <span>Starstone</span>
        </Link>
        {search && <div ref={searchRef} className="map-search" />}
      </div>
      <button type="button" className="map-locate" aria-label="Show my location" onClick={() => locateMe(true)}>
        <LocateIcon />
      </button>
      {trust && (
        <aside className="map-trust" aria-label="Why you can trust these reviews">
          <ShieldIcon />
          <div>
            <h2>Why you can trust these reviews</h2>
            <p>Every review is recorded on a public blockchain the moment it's posted. Nobody, including us or the organisation, can edit or delete it.</p>
          </div>
        </aside>
      )}
    </div>
  );
}
