import TopBar from "./TopBar.jsx";
import { formatDate } from "../lib/format.js";
import { LEGAL_UPDATED } from "../lib/site.js";
import { useTitle } from "../lib/usePlaceSelection.js";

/** Layout for the privacy policy and terms: a readable single column. */
export default function LegalPage({ title, intro, children }) {
  useTitle(title);
  return (
    <div className="page">
      <section className="slab">
        <TopBar brand />
        <div className="legal-head">
          <h1 style={{ fontSize: "clamp(28px, 4vw, 38px)" }}>{title}</h1>
          <p className="lede">{intro}</p>
          <span className="legal-updated">Last updated {formatDate(LEGAL_UPDATED)}</span>
        </div>
      </section>
      <article className="legal">{children}</article>
    </div>
  );
}
