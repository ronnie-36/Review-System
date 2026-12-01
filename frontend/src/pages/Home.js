import React, { useEffect } from "react";
import "./css/Home.css";
import Header from "../components/Header";
import OrgSearch from "../components/OrgSearch";
import { toast } from "react-toastify";

const GEO_TOAST_ID = "geolocation-warning";

function Home({ logged, setLogged, org, setOrg }) {
  // Warn once per mount (not on every render) if we can't use the user's location.
  // "prompt" is not warned about: the map asks for location itself, which shows the browser prompt.
  useEffect(() => {
    if (!navigator.geolocation) {
      toast.warn("Unable to locate your location.", { toastId: GEO_TOAST_ID });
      return;
    }
    if (!navigator.permissions?.query) return; // older Safari has no Permissions API

    let cancelled = false;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((result) => {
        if (!cancelled && result.state === "denied") {
          toast.warn(
            "Could not fetch current location. Please recheck location permissions.",
            { toastId: GEO_TOAST_ID }
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <Header logged={logged} setLogged={setLogged} />

      <div className="d-flex flex-column align-items-center mt-3">
        <div className="fw-bold mb-3">
          Search and Select an Organization on the Map
        </div>
        <OrgSearch org={org} setOrg={setOrg} />
      </div>
    </>
  );
}

export default Home;
