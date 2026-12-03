import "./App.css";
import React, { useCallback, useEffect, useState } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import "react-toastify/dist/ReactToastify.css";

import Login from "./pages/Login";
import Home from "./pages/Home";
import OrgView from "./pages/OrgView";
import UserDetails from "./pages/UserDetails";
import AddPhone from "./pages/AddPhone";
import { checkLogin } from "./apiHelpers/authentication";
import { ToastContainer } from "react-toastify";
import { Spinner } from "reactstrap";

function App() {
  const [user, setUser] = useState(null);
  const [org, setOrg] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("org"));
    } catch {
      return null;
    }
  });
  const [authLoading, setAuthLoading] = useState(true);

  // A user counts as logged in once their phone is verified (Google sign-ins add it at /addphone).
  const logged = Boolean(user?.hasPhone);
  const userID = logged ? user.id : null;

  // Re-reads the session from the backend; call after logging in or out.
  const refreshAuth = useCallback(async () => {
    setUser(await checkLogin());
  }, []);

  const setLogged = useCallback(
    (value) => (value ? refreshAuth() : setUser(null)),
    [refreshAuth]
  );

  useEffect(() => {
    localStorage.removeItem("user"); // no longer used; the session lives in an httpOnly cookie
    refreshAuth().finally(() => setAuthLoading(false));
  }, [refreshAuth]);

  return (
    <>
      {authLoading ? (
        <div className="vw-100 vh-100 d-flex justify-content-center align-items-center">
          <Spinner>Loading...</Spinner>
        </div>
      ) : (
        <Router basename="/">
          <ToastContainer />
          <Routes>
            <Route
              path="/"
              element={
                <Home
                  logged={logged}
                  setLogged={setLogged}
                  userID={userID}
                  org={org}
                  setOrg={setOrg}
                />
              }
            />
            <Route
              path="/login"
              element={
                <Login logged={logged} setLogged={setLogged} userID={userID} />
              }
            />
            <Route
              path="/addPhone"
              element={
                <AddPhone
                  logged={logged}
                  setLogged={setLogged}
                  userID={userID}
                />
              }
            />
            <Route
              path="/orgview"
              element={
                <OrgView
                  logged={logged}
                  setLogged={setLogged}
                  userID={userID}
                  org={org}
                />
              }
            />
            <Route
              path="/userdetails"
              element={
                <UserDetails
                  logged={logged}
                  setLogged={setLogged}
                  userID={userID}
                />
              }
            />
          </Routes>
        </Router>
      )}
    </>
  );
}

export default App;
