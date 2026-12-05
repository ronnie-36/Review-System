export default function Spinner({ label = "Loading" }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function LoadingPage({ label }) {
  return (
    <div className="loading-page">
      <Spinner label={label} />
    </div>
  );
}
