import { Link } from "react-router-dom";
import TopBar from "../components/TopBar.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";

export default function NotFound({ message = "There's nothing at this address." }) {
  useTitle("Not found");
  return (
    <div className="page">
      <section className="slab">
        <TopBar brand />
      </section>
      <main className="content" style={{ alignItems: "center", textAlign: "center", padding: "72px 20px" }}>
        <h1 style={{ fontSize: 32 }}>Not found</h1>
        <p className="muted" style={{ margin: 0 }}>{message}</p>
        <Link to="/" className="btn btn-primary">Back to the map</Link>
      </main>
    </div>
  );
}
