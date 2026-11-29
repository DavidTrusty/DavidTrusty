/** Persistent, unmistakable environment banner. Values come from the API, never from client configuration. */
export function EnvBanner({ environment, simulated }: { environment: string | null; simulated?: boolean }) {
  const env = (environment ?? 'unknown').toLowerCase();
  let cls = 'env-unknown';
  let text = 'ENVIRONMENT UNKNOWN — the API did not report an environment';
  if (env === 'demo') {
    cls = 'env-demo';
    text = 'DEMO MODE — simulated data, no real money';
  } else if (env === 'sandbox') {
    cls = 'env-sandbox';
    text = simulated ? 'SANDBOX — provider test systems, simulated data, no real money' : 'SANDBOX — provider test systems, no real money';
  } else if (env === 'production') {
    cls = 'env-production';
    text = 'PRODUCTION — live customer data and real money';
  }
  return (
    <div className={`env-banner ${cls}`} role="status" data-testid="env-banner" data-env={env}>
      <span className="env-dot" aria-hidden="true" />
      <strong>{text}</strong>
    </div>
  );
}
