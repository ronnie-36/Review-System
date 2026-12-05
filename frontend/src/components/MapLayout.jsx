import { Suspense, useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import MapPanel from "./MapPanel.jsx";
import { LoadingPage } from "./Spinner.jsx";
import { usePlaceSelection } from "../lib/usePlaceSelection.js";
import { useTheme } from "../lib/theme.jsx";

/**
 * Map on the left, page on the right. The map stays mounted while you move between the home
 * panel and place panels, so only the right side changes. Panels talk to the map through the
 * outlet context: { setFocus, nearby, selection }.
 */
export default function MapLayout() {
  const location = useLocation();
  const panelRef = useRef(null);
  const [focus, setFocus] = useState(null); // { center, zoom, orgId }
  const [nearby, setNearby] = useState(null);
  const selection = usePlaceSelection();
  const startedHome = useRef(location.pathname === "/");
  const { theme } = useTheme();

  // A new panel starts at the top.
  useEffect(() => {
    panelRef.current?.scrollTo(0, 0);
    if (window.matchMedia?.("(max-width: 900px)").matches) window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="atlas">
      <MapPanel
        key={theme}
        colorScheme={theme}
        focus={focus}
        selectedOrgId={focus?.orgId}
        selectedPlace={selection.selected}
        onSelect={selection.select}
        onNearby={setNearby}
        locateOnLoad={startedHome.current}
      />
      <main className="atlas-panel" ref={panelRef}>
        {/* Its own boundary: a lazy panel loading must not unmount the map. */}
        <Suspense fallback={<LoadingPage />}>
          <Outlet context={{ setFocus, nearby, selection }} />
        </Suspense>
      </main>
    </div>
  );
}
