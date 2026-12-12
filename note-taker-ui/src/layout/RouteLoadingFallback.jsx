export default function RouteLoadingFallback() {
  return (
    <div className="page-loading" role="status" aria-live="polite">
      <span className="page-loading__word">Still coming…</span>
    </div>
  );
}
