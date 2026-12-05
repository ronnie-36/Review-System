import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { reviews } from "../lib/api.js";
import { REPORT_NOTE_MAX, REPORT_REASONS } from "../lib/reports.js";
import { CloseIcon } from "./Icons.jsx";

/**
 * Reporting a review: one of the narrow reasons, an optional note. A person decides, and the
 * decision goes in the public moderation log. Rendered only while open (a modal <dialog>).
 */
export default function ReportDialog({ reviewID, onClose }) {
  const ref = useRef(null);
  const [reason, setReason] = useState(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal?.();
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (!reason) return;
    setSending(true);
    try {
      await reviews.report(reviewID, reason, note.trim());
      toast.success("Report sent. A person will check it against the rules.");
      onClose();
    } catch (err) {
      toast.error(err.message);
      setSending(false);
    }
  }

  return (
    <dialog ref={ref} className="sheet" aria-labelledby="report-title" onClose={onClose} onCancel={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet-panel" onSubmit={submit}>
        <div className="sheet-head">
          <h2 id="report-title">Report this review</h2>
          <button type="button" className="sheet-close" aria-label="Close" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Starstone hides a review only if it breaks one of these rules, never for being negative. A hidden review stays recorded on-chain and its rating still counts.
        </p>
        <fieldset className="report-reasons">
          <legend className="label">What's wrong with it?</legend>
          {Object.entries(REPORT_REASONS).map(([value, label]) => (
            <label key={value} className={`report-reason${reason === value ? " is-checked" : ""}`}>
              <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label className="label" htmlFor="report-note">Anything we should know? <span className="muted">(optional)</span></label>
          <textarea id="report-note" className="textarea" style={{ minHeight: 84 }} maxLength={REPORT_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Every decision is published in the <Link to="/moderation" onClick={onClose}>moderation log</Link>. Your name and number never are.
        </p>
        <div className="sheet-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!reason || sending}>{sending ? "Sending…" : "Send report"}</button>
        </div>
      </form>
    </dialog>
  );
}
