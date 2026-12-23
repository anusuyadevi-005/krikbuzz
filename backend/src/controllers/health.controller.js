/**
 * Returns the mandatory health status payload for automated checks.
 * Must return HTTP 200 with exactly `{ "status": "ok" }`.
 */
export function getHealth(_req, res) {
  res.status(200).json({ status: 'ok' });
}
