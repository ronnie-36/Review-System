// Map + place search, using the Places API (New) in the Maps JavaScript API.
// (The legacy PlacesService / Autocomplete can't be enabled on new Google Cloud projects.)
//
// Selecting a place (search box, a nearby marker, or a point of interest on the map) calls
// setPlaceID with its Google place ID, which the backend uses to look up / create the org.

const DEFAULT_CENTER = { lat: 22.520657021229354, lng: 75.92093767747048 };
const NEARBY_RADIUS_METERS = 200;
const PLACE_FIELDS = ["id", "displayName", "formattedAddress", "location"];

export default async function initMap(google, setPlaceID) {
  const { Place, PlaceAutocompleteElement } = await google.maps.importLibrary("places");

  const map = new google.maps.Map(document.getElementById("map"), {
    center: DEFAULT_CENTER,
    zoom: 15,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
    clickableIcons: true,
  });
  const mainMarker = new google.maps.Marker({ position: DEFAULT_CENTER, map });

  const infowindow = new google.maps.InfoWindow();
  const infowindowContent = document.getElementById("infowindow-content");
  infowindow.setContent(infowindowContent);

  // Shows a place's name/address in the info window and makes it the selected place.
  const select = (place, anchor) => {
    infowindowContent.querySelector("#place-name").textContent = place.displayName ?? "";
    infowindowContent.querySelector("#place-address").textContent = place.formattedAddress ?? "";
    infowindow.open({ map, anchor, shouldFocus: false });
    setPlaceID(place.id);
  };

  let markers = [];
  const showPlaces = (places) => {
    markers.forEach((m) => m.setMap(null));
    markers = places.map((place) => {
      const marker = new google.maps.Marker({
        position: place.location,
        map,
        title: place.displayName,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 7,
          fillColor: "#0d6b54",
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
      });
      marker.addListener("click", () => select(place, marker));
      return marker;
    });
    return markers;
  };

  // Places within ~200 m of a point.
  const searchNear = async (center) => {
    try {
      const { places } = await Place.searchNearby({
        fields: PLACE_FIELDS,
        locationRestriction: { center, radius: NEARBY_RADIUS_METERS },
        maxResultCount: 20,
      });
      showPlaces(places);
    } catch (err) {
      console.warn("Nearby search failed:", err);
    }
  };

  const fetchPlace = async (place) => {
    await place.fetchFields({ fields: [...PLACE_FIELDS, "viewport"] });
    return place;
  };

  // Search box (Google's Place Autocomplete widget).
  const autocomplete = new PlaceAutocompleteElement();
  autocomplete.id = "place-autocomplete";
  autocomplete.setAttribute("placeholder", "Search for an organization");
  map.controls[google.maps.ControlPosition.TOP_LEFT].push(autocomplete);

  const onPicked = async (placeOrPrediction) => {
    if (!placeOrPrediction) return;
    const place = await fetchPlace(
      typeof placeOrPrediction.toPlace === "function" ? placeOrPrediction.toPlace() : placeOrPrediction
    );
    if (place.viewport) map.fitBounds(place.viewport);
    else {
      map.setCenter(place.location);
      map.setZoom(17);
    }
    mainMarker.setPosition(place.location);
    const [marker] = showPlaces([place]);
    select(place, marker);
  };
  // "gmp-select" is the current event; "gmp-placeselect" is its older name.
  autocomplete.addEventListener("gmp-select", (e) => onPicked(e.placePrediction));
  autocomplete.addEventListener("gmp-placeselect", (e) => onPicked(e.place));

  // Clicking a point of interest selects it directly; clicking elsewhere shows nearby places.
  map.addListener("click", async (e) => {
    mainMarker.setPosition(e.latLng);
    if (e.placeId) {
      e.stop(); // suppress Google's default info window
      try {
        const place = await fetchPlace(new Place({ id: e.placeId }));
        const [marker] = showPlaces([place]);
        select(place, marker);
      } catch (err) {
        console.warn("Couldn't load that place:", err);
      }
      return;
    }
    searchNear(e.latLng);
  });

  searchNear(DEFAULT_CENTER);
  return { map, mainMarker, searchNear };
}
