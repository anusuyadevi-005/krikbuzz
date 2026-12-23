# Known Limitations

1. **Simulated Cricket Data:** Match `demo` (India vs Australia) is a weighted random T20 simulator — not a real international feed. Super Overs and every obscure MCC edge case (e.g., retired hurt, DLS rain curtailment) are outside scope.
2. **External Services Not Provisioned in Local Repo:** Real MongoDB Atlas, Managed Redis, Gemini API key, VAPID push keys, and public HTTPS hosting (Vercel / Railway / Render) are not configured locally. Live integration behavior against those services must be verified once credentials and hosting are approved.
3. **Browser-Side JWT Storage (`localStorage`):** Preserves the Bearer JWT contract cleanly across page refreshes, but increases exposure if an XSS flaw existed. Mitigated by React escaping (zero `dangerouslySetInnerHTML`), strict input validation, Helmet CSP/headers, and short token TTL (`1d`).
4. **Dependency Audit Advisories:** `mongoose@8` (`mongodb` driver), `vitest@3`, and `vite-plugin-pwa@2` carry transitive `npm audit` warnings whose fixes require breaking major upgrades. Documented with mitigations in [security-report.md](./security-report.md).
5. **Unbounded Historical Replay Endpoint:** `GET /api/matches/:id/balls?since=0` fulfills the mandatory contract without silent truncation, which can grow expensive over very long-running matches. Future production archival should add CDN-cached innings snapshots while keeping `?since=` compatible.
6. **Web Push Delivery Semantics:** External browser push services provide best-effort delivery, not strict exactly-once OS notification delivery.
7. **Voice Input Provider Privacy:** Web Speech API may route audio through the browser vendor's external speech service; Krikbuzz Live explicitly discloses this in the UI and never uploads audio to its own backend.
8. **Single-Host Benchmarks Only:** All measured 50-client WS load reports so far were executed on loopback (`127.0.0.1`), not over public internet/TLS/WAN or multi-instance Redis Docker containers.
