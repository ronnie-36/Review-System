import { Link } from "react-router-dom";
import TopBar from "../components/TopBar.jsx";
import { useTitle } from "../lib/usePlaceSelection.js";

/** `inPanel`: shown in the right-hand panel next to the map (no logo; the map has it). */
export default function NotFound({ message = "There's nothing at this address.", inPanel = false }) {
  useTitle("Not found");
  const body = (
    <>
      <section className="slab">
        <TopBar brand={!inPanel} />
      </section>
      <div className="content" style={{ alignItems: "center", textAlign: "center", padding: "72px 20px" }}>
        <h1 style={{ fontSize: 32 }}>Not found</h1>
        <p className="muted" style={{ margin: 0 }}>{message}</p>
        <Link to="/" className="btn btn-primary">Back to the map</Link>
      </div>
    </>
  );
  return inPanel ? body : <div className="page">{body}</div>;
}
