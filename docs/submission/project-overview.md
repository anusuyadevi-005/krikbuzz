# Krikbuzz Live — Project Overview

**Tagline:** Real-Time AI-Powered Cricket Match Centre

## Problem Statement
Fans watching live cricket want sub-second score updates, ordered ball-by-ball commentary, interactive over predictions, live standings, moderated fan chat, and grounded AI answers — even across flaky mobile networks, browser refreshes, and multiple backend instances.

## Solution
Krikbuzz Live is a mobile-first full-stack match centre engineered around **persistent monotonic event sequencing** in MongoDB, **native WebSocket (`ws`) broadcasting** with race-safe replay, **Redis Pub/Sub + Lua rate limiting + leader leasing** for horizontal scaling, and **grounded, non-blocking Gemini AI** services (chat moderation, async ball commentary, structured RAG match Q&A, and 3-highlight innings summaries).

## Key Capabilities
- Always-live simulated T20 match (`demo`, India vs Australia) emitting a valid delivery every ~2.5 seconds.
- Exact mandatory REST & native WebSocket contracts preserved across Phases 1–10.
- Server-authoritative next-over predictions (`0-5`, `6-10`, `11+`), race-safe locking on the first delivery (including wides/no-balls), and idempotent settlement.
- Rate-limited fan chat (`5 attempts / 10s`) with fail-closed AI moderation rejecting abuse with HTTP `422`.
- 6-layer hallucination defense for **Ask the Match** plus 52-case automated evaluation dataset.
- Installable PWA, IndexedDB public scorecard offline mode, opt-in Web Push wicket alerts, voice input (`en-IN`, `ta-IN`, `hi-IN`), and Docker/Nginx multi-instance scaling blueprint.
