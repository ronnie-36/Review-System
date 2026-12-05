import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { orgs } from "./api.js";

/**
 * What happens when someone picks a place on the map: places we know open their panel; others are
 * looked up (and created, for signed-in users). If nobody has looked a place up yet and the person
 * isn't signed in, the home panel shows it with an invitation to be the first (`unknown: true`).
 */
export function usePlaceSelection() {
  const navigate = useNavigate();
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);

  const select = useCallback(
    async (place) => {
      if (place.orgID) {
        setSelected(null);
        return navigate(`/place/${place.orgID}`);
      }
      setSelected({ ...place, unknown: false });
      setBusy(true);
      try {
        const org = await orgs.byPlaceId(place.placeId);
        if (org) {
          setSelected(null);
          navigate(`/place/${org.orgID}`);
        } else {
          setSelected({ ...place, unknown: true });
          navigate("/");
        }
      } catch (err) {
        toast.error(err.message);
      } finally {
        setBusy(false);
      }
    },
    [navigate]
  );

  return { selected, busy, select, clear: useCallback(() => setSelected(null), []) };
}

/** Sets the browser tab title. */
export function useTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · Starstone` : "Starstone · Ratings set in stone";
  }, [title]);
}
