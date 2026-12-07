import { Suspense, lazy, useEffect } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import Home from "./pages/Home.jsx";
import Place from "./pages/Place.jsx";
import NotFound from "./pages/NotFound.jsx";
import MapLayout from "./components/MapLayout.jsx";
import { LoadingPage } from "./components/Spinner.jsx";
import { useAuth } from "./lib/session.jsx";
import { takeRememberedNext } from "./lib/next.js";

// Loaded on demand: the phone-number library alone is most of the bundle.
const SignIn = lazy(() => import("./pages/SignIn.jsx"));
const WriteReview = lazy(() => import("./pages/WriteReview.jsx"));
const MyReviews = lazy(() => import("./pages/MyReviews.jsx"));
const Account = lazy(() => import("./pages/Account.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));
const ModerationLog = lazy(() => import("./pages/ModerationLog.jsx"));
const Admin = lazy(() => import("./pages/Admin.jsx"));
const Privacy = lazy(() => import("./pages/Privacy.jsx"));
const Terms = lazy(() => import("./pages/Terms.jsx"));

// After Google sign-in the backend redirects to "/"; continue to where the person was going.
function ResumeAfterSignIn() {
  const { signedIn } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!signedIn) return;
    const next = takeRememberedNext();
    if (next) navigate(next, { replace: true });
  }, [signedIn, navigate]);
  return null;
}

export default function App() {
  return (
    <>
      <ResumeAfterSignIn />
      <Suspense fallback={<LoadingPage />}>
      <Routes>
        <Route element={<MapLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/place/:id" element={<Place />} />
          <Route path="/place/:id/review" element={<WriteReview />} />
        </Route>
        {/* /login and /addphone are where the backend redirects after Google sign-in. */}
        <Route path="/login" element={<SignIn mode="signin" />} />
        <Route path="/signin" element={<Navigate to="/login" replace />} />
        <Route path="/addphone" element={<SignIn mode="addPhone" />} />
        <Route path="/me" element={<MyReviews />} />
        <Route path="/account" element={<Account />} />
        <Route path="/u/:address" element={<Profile />} />
        <Route path="/moderation" element={<ModerationLog />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      <ToastContainer position="bottom-center" autoClose={4000} hideProgressBar newestOnTop theme="dark" closeOnClick={false} />
    </>
  );
}
