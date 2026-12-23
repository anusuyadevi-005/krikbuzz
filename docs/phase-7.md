# Phase 7 Walkthrough — AI Commentary, Grounded Match Q&A & Innings Summaries

This guide explains how **Krikbuzz Live** integrates Gemini (`@google/genai`) for **non-blocking AI commentary**, **grounded Match Q&A (structured RAG)**, and **AI innings summaries with 3 factual highlights**—with strong defenses against hallucinations and prompt injection.

---

## 1. AI Commentary Pipeline (Asynchronous & Non-Blocking)

```mermaid
flowchart LR
    Sim["MatchSimulator"]
    DB[("MongoDB: balls<br/>(fallback + job queue)")]
    WS["WebSocket Hub<br/>(/ws)"]
    Worker["CommentaryWorker<br/>(micro-batch=4, conc=2)"]
    Gem["Gemini 2.5 Flash"]
    Val["outputValidator.js"]

    Sim -- "1. Atomic commit" --> DB
    Sim -- "2. Immediate broadcast" --> WS
    Worker -- "3. Claim pending / expired leases" --> DB
    Worker -- "4. Micro-batch prompt" --> Gem
    Gem -- "5. Structured JSON" --> Val
    Val -- "6a. Valid -> update Ball" --> DB
    Val -- "6b. Invalid -> retry / fallback" --> DB
    DB -- "7. commentary_update (ballSeq)" --> WS
```

**Why micro-batching?**
At 1 delivery every 2.5 seconds:
- **24 deliveries / min**
- **1,440 deliveries / hour**
- **34,560 deliveries / day**

Batching `AI_COMMENTARY_BATCH_SIZE=4` deliveries into a single Gemini request cuts request count by **~4×** while mapping and validating every single `seq` independently. Each delivery still keeps its own `fallbackCommentary` so the UI never hides a ball waiting for AI.

---

## 2. Grounded Match Q&A Pipeline (Structured RAG)

```mermaid
flowchart TD
    Q["User Question<br/>POST /api/matches/:id/ask"]
    Auth["JWT Auth + Per-User Rate Limit<br/>(5 / 60s)"]
    Intent["Allowlisted Intent Classifier<br/>(English / Tamil / Hindi)"]
    PI["Prompt Injection / Unsupported<br/>-> Honest Refusal"]
    Ctx["MatchContextService<br/>(Consistent cycle + asOfSeq)"]
    Det["Deterministic Stats Engine<br/>(Exact runs, CRR, RRR, leaders)"]
    Gem["Gemini phrasing (optional)"]
    Val["Validate evidenceIds & numbers"]
    Out["JSON { answer, asOfSeq, grounded, source }"]

    Q --> Auth --> Intent
    Intent -- "Injection / External / Future" --> PI --> Out
    Intent -- "Supported Match Intent" --> Ctx --> Det --> Gem --> Val
    Val -- "Valid" --> Out
    Val -- "Invalid / Unavailable" --> Det --> Out
```

**Why not ask Gemini to calculate cricket stats directly?**
LLMs are probabilistic language models—they make arithmetic errors and hallucinate missing facts. Backend code computes every official statistic (`runRate`, `requiredRunRate`, top scorer, top bowler excluding run-outs, boundaries, extras, last over, leaderboard) deterministically at a single `asOfSeq`. Gemini only explains those verified facts.

---

## 3. Six Layers of Hallucination Prevention

1. **Authoritative retrieval:** Reads only committed MongoDB documents at a consistent `(matchCycle, asOfSeq)` snapshot.
2. **Deterministic calculations:** All numbers calculated in Node.js, never by the LLM.
3. **Restricted system prompts:** Treat user questions as untrusted data; forbid outside cricket knowledge.
4. **Structured JSON validation (`Zod` + `outputValidator.js`):** Rejects unknown numbers, uninvolved players, visual hallucinations (`yorker`, `150 km/h`, `cover drive`), secret leaks, and invalid `evidenceIds`.
5. **Explicit unsupported-question refusal:** Weather, career stats, 2023 World Cup, guaranteed winners, and prompt injections return honest refusals immediately.
6. **Verified deterministic fallback:** Failed validations safely fall back to verified backend-generated answers/commentary rather than serving hallucinated text.

*Note: No LLM system can guarantee 0% hallucinations universally, which is why deterministic validation + fallback are essential.*

---

## 4. Innings Summary & Failure Recovery

```mermaid
flowchart LR
    End["innings:completed"]
    Job["InningsSummary Doc<br/>(unique: matchId+cycle+innings)"]
    W["CommentaryWorker"]
    Gem["Gemini (exact 3 highlights)"]
    Fallback["Deterministic 3-highlight fallback"]
    WS["WebSocket innings_summary"]

    End --> Job --> W
    W --> Gem
    Gem -- "Valid (3 highlights)" --> WS
    Gem -- "Unavailable / retries exhausted" --> Fallback --> WS
```

If the server restarts mid-processing, **atomic `processingLeaseUntil` leases** expire after 30 seconds and the worker automatically reclaims unfinished `Ball` commentary jobs and `InningsSummary` jobs.

---

## 5. Gemini Cost & Quota Tradeoffs

| Mode | Requests / hour | Notes |
| --- | ---: | --- |
| 1 request per ball | ~1,440 | Highest quota/cost |
| Micro-batch (`batchSize = 4`) | ~360 | **4× fewer API requests**, preserves per-ball commentary |
| Key missing / quota hit | 0 | Deterministic fallback keeps live match running; coverage % reported honestly on `/admin` |

---

## 6. Technical Walkthrough Q&A

1. **Why never await Gemini before broadcasting a ball?** Gemini calls take 300ms–2000ms+; awaiting them would violate the `< 1000ms` WebSocket delivery requirement and stall the simulator.
2. **What is RAG here without a vector database?** Structured RAG: cricket stats are exact relational/numeric data, so indexed MongoDB retrieval + deterministic aggregation beats vector similarity search.
3. **Why keep `fallbackCommentary` alongside AI `commentary`?** So fans see factual text instantly on ball delivery, and even if Gemini hits quota, immutable scoring fields and fallback descriptions remain intact.
4. **How does `commentary_update` avoid creating duplicate balls?** It uses `type: "commentary_update"` with `ballSeq` (updating an existing item in place) and never touches `Match.lastSeq`.
