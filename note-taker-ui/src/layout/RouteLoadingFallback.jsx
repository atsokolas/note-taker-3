export default function RouteLoadingFallback({ label = 'Loading page' }) {
  return (
    <div className="page-loading" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <span className="page-loading__word" aria-hidden="true"><i /><i /><i /></span>
    </div>
  );
}
