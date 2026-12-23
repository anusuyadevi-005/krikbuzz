import mongoose from 'mongoose';
import { env } from '../config/env.js';
import {
  applyDelivery,
  createInitialMatchCycle,
  generateOutcome,
} from '../engine/scoringEngine.js';
import Ball from '../models/Ball.js';
import InningsStats from '../models/InningsStats.js';
import Match from '../models/Match.js';
import OutboxEvent from '../models/OutboxEvent.js';
import { eventBus as defaultEventBus } from './eventBus.js';
import { formatBall, formatScoreboard } from './matchSerializer.js';

/**
 * Checks whether the current MongoDB topology supports multi-document transactions
 * (true for replica sets such as MongoDB Atlas and mongos routers; false for standalone).
 */
function supportsTransactions(connection = mongoose.connection) {
  const topologyType = connection?.client?.topology?.description?.type;
  return topologyType === 'ReplicaSetWithPrimary' || topologyType === 'Sharded';
}

/**
 * Single-instance, serialized cricket match simulator.
 *
 * Concurrency & Consistency:
 * - An internal promise chain (`mutex`) serializes automatic ticks and manual
 *   admin `POST /api/matches/:id/simulate` requests so they never overlap or race.
 * - Uses recursive `setTimeout` instead of `setInterval` so slow ticks never stack.
 * - On replica sets (e.g. MongoDB Atlas), writes Ball + InningsStats + Match inside
 *   an ACID transaction. On standalone MongoDB (e.g. local dev / mongodb-memory-server),
 *   writes Ball first (unique index on matchId + seq), then InningsStats & Match with
 *   explicit compensating rollback if any downstream write fails.
 * - Emits events on `eventBus` ONLY after persistence succeeds.
 *
 * Multi-instance note:
 * Before running multiple backend instances behind a load balancer, add Redis-based
 * distributed locking / leader election so only one instance runs the demo simulator.
 */
export class MatchSimulator {
  constructor({
    matchId = env.DEMO_MATCH_ID,
    intervalMs = env.SIMULATION_INTERVAL_MS,
    rng = Math.random,
    outcomeProvider = null,
    eventBus = defaultEventBus,
    autoLog = !env.isTest,
    leaderLock = null,
    publisher = null,
  } = {}) {
    this.matchId = matchId;
    this.intervalMs = intervalMs;
    this.rng = rng;
    this.outcomeProvider = outcomeProvider;
    this.eventBus = eventBus;
    this.autoLog = autoLog;
    this.leaderLock = leaderLock;
    this.publisher = publisher;

    this._timer = null;
    this._running = false;
    this._stopRequested = false;
    this._mutex = Promise.resolve();
    this._lastTickAt = null;
    this._ticksCompleted = 0;
  }

  _emit(eventName, payload) {
    if (this.publisher) {
      this.publisher.publish(eventName, payload);
    } else {
      this.eventBus.safeEmit(eventName, payload);
    }
  }

  isLeaderActive() {
    return this.leaderLock ? Boolean(this.leaderLock.isLeader) : true;
  }

  getStatus() {
    return {
      matchId: this.matchId,
      running: this._running,
      intervalMs: this.intervalMs,
      lastTickAt: this._lastTickAt,
      ticksCompleted: this._ticksCompleted,
      isLeader: this.isLeaderActive(),
      fenceToken: this.leaderLock?.fenceToken ?? 0,
      leadershipChanges: this.leaderLock?.leadershipChanges ?? 0,
    };
  }

  /**
   * Serializes async operations per simulator instance so automatic and manual
   * simulation requests execute strictly one at a time.
   */
  _runSerialized(task) {
    const run = this._mutex.then(task, task);
    this._mutex = run.catch(() => {});
    return run;
  }

  /**
   * Public lock wrapper so prediction submissions execute strictly serialized
   * with automatic and admin-triggered deliveries (zero over-start locking race).
   */
  runWithLock(task) {
    return this._runSerialized(task);
  }

  /**
   * Ensures the match exists in MongoDB and reconciles `lastSeq` against the highest
   * persisted Ball document (protects sequence continuity across abrupt crashes/restarts).
   */
  async ensureInitialized() {
    return this._runSerialized(async () => {
      return this._ensureInitializedLocked();
    });
  }

  async _ensureInitializedLocked() {
    let match = await Match.findOne({ matchId: this.matchId });

    if (!match) {
      const { matchState, inningsStats } = createInitialMatchCycle({
        matchId: this.matchId,
        matchCycle: 1,
        lastSeq: 0,
        rng: this.rng,
      });

      match = await Match.create(matchState);
      await InningsStats.create(inningsStats);

      if (this.autoLog) {
        console.log(
          `[Simulator] Initialized match "${this.matchId}" (${match.title}, cycle ${match.matchCycle}).`
        );
      }
      return match;
    }

    // Reconcile lastSeq against highest persisted ball to guarantee strict monotonicity.
    const latestBall = await Ball.findOne({ matchId: this.matchId })
      .sort({ seq: -1 })
      .select('seq')
      .lean();

    if (latestBall && latestBall.seq > match.lastSeq) {
      match.lastSeq = latestBall.seq;
      await Match.updateOne({ matchId: this.matchId }, { $set: { lastSeq: latestBall.seq } });
    }

    // Ensure the active innings stats document exists.
    const statsExists = await InningsStats.exists({
      matchId: this.matchId,
      matchCycle: match.matchCycle,
      innings: match.currentInnings,
    });

    if (!statsExists) {
      const battingTeamObj =
        match.teams.teamA.name === match.currentBattingTeam
          ? match.teams.teamA
          : match.teams.teamB;
      const bowlingTeamObj =
        match.teams.teamA.name === match.currentBowlingTeam
          ? match.teams.teamA
          : match.teams.teamB;

      const { inningsStats } = createInitialMatchCycle({
        matchId: this.matchId,
        matchCycle: match.matchCycle,
        lastSeq: match.lastSeq,
        teams: match.teams,
        rng: this.rng,
      });
      await InningsStats.create({
        ...inningsStats,
        innings: match.currentInnings,
        battingTeam: battingTeamObj.name,
        bowlingTeam: bowlingTeamObj.name,
      });
    }

    return match;
  }

  /**
   * Starts the automatic simulation loop. Idempotent — calling start() repeatedly
   * never spawns duplicate timers.
   */
  async start() {
    if (this._running) {
      return;
    }

    await this.ensureInitialized();

    this._stopRequested = false;
    this._running = true;

    if (this.autoLog) {
      console.log(
        `[Simulator] Started automatic simulation for "${this.matchId}" every ${this.intervalMs}ms.`
      );
    }

    this._scheduleNextTick();
  }

  _scheduleNextTick() {
    if (this._stopRequested || !this._running) {
      return;
    }

    this._timer = setTimeout(async () => {
      this._timer = null;
      if (this._stopRequested) return;

      try {
        // When distributed leader lock is configured, ONLY the valid leader steps automatically.
        if (this.leaderLock) {
          const { acquired } = await this.leaderLock.tryAcquire();
          if (!acquired) {
            return;
          }
        }
        await this.stepOnce({ fenceToken: this.leaderLock?.fenceToken ?? null });
      } catch (error) {
        if (error?.code !== 'STALE_LEADER') {
          console.error(`[Simulator] Tick error for "${this.matchId}":`, error?.message || error);
        }
      } finally {
        if (!this._stopRequested && this._running) {
          this._scheduleNextTick();
        }
      }
    }, this.intervalMs);

    // Do not prevent Node from exiting during graceful shutdown or tests.
    if (typeof this._timer.unref === 'function') {
      this._timer.unref();
    }
  }

  /**
   * Cleanly stops the timer and waits for any in-flight delivery write to finish.
   */
  async stop() {
    this._stopRequested = true;
    this._running = false;

    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }

    await this._mutex;

    if (this.autoLog) {
      console.log(`[Simulator] Stopped simulator for "${this.matchId}".`);
    }
  }

  /**
   * Generates, validates, atomically persists, and broadcasts ONE delivery.
   * Shared by both the automatic loop and admin `POST /api/matches/:id/simulate`.
   *
   * @param {{ outcome?: object }} [options] - Optional deterministic outcome override for tests.
   */
  async stepOnce(options = {}) {
    return this._runSerialized(async () => {
      return this._executeSingleStep(options);
    });
  }

  async _executeSingleStep({
    outcome: explicitOutcome,
    fenceToken = this.leaderLock?.fenceToken ?? null,
  } = {}) {
    let matchDoc = await Match.findOne({ matchId: this.matchId }).lean();
    if (!matchDoc) {
      matchDoc = (await this._ensureInitializedLocked()).toObject();
    }

    // Stale-leader fencing check: refuse writes if a higher fence token already committed.
    if (fenceToken !== null && (matchDoc.leaderFenceToken ?? 0) > fenceToken) {
      const err = new Error('Stale simulator leader blocked by fencing token');
      err.code = 'STALE_LEADER';
      throw err;
    }

    // Reconcile lastSeq safely in case another process/test inserted a ball directly.
    const latestBall = await Ball.findOne({ matchId: this.matchId })
      .sort({ seq: -1 })
      .select('seq')
      .lean();
    const baseLastSeq = Math.max(matchDoc.lastSeq ?? 0, latestBall?.seq ?? 0);

    let cycleStartedEvent = null;
    let workingMatch = { ...matchDoc, lastSeq: baseLastSeq };
    let workingStats;

    // If the previous match cycle ended on the last tick, start the next cycle seamlessly
    // while keeping matchId ("demo") unchanged and preserving lastSeq forever.
    if (workingMatch.status === 'completed') {
      const nextCycleNumber = workingMatch.matchCycle + 1;
      const fresh = createInitialMatchCycle({
        matchId: this.matchId,
        matchCycle: nextCycleNumber,
        lastSeq: baseLastSeq,
        rng: this.rng,
      });

      workingMatch = fresh.matchState;
      workingStats = fresh.inningsStats;
      cycleStartedEvent = {
        matchId: this.matchId,
        matchCycle: nextCycleNumber,
        seq: baseLastSeq,
        title: workingMatch.title,
      };
    } else {
      workingStats = await InningsStats.findOne({
        matchId: this.matchId,
        matchCycle: workingMatch.matchCycle,
        innings: workingMatch.currentInnings,
      }).lean();

      if (!workingStats) {
        throw new Error(
          `Missing InningsStats for match=${this.matchId}, cycle=${workingMatch.matchCycle}, innings=${workingMatch.currentInnings}`
        );
      }
    }

    const nextSeq = baseLastSeq + 1;
    const outcome =
      explicitOutcome ??
      (this.outcomeProvider
        ? this.outcomeProvider({ matchState: workingMatch, inningsStats: workingStats })
        : generateOutcome({ isFreeHit: workingMatch.isFreeHit, rng: this.rng }));

    const transition = applyDelivery({
      matchState: workingMatch,
      inningsStats: workingStats,
      outcome,
      seq: nextSeq,
      timestamp: new Date(),
      rng: this.rng,
    });

    const isCycleTransition = Boolean(cycleStartedEvent);
    const previousMatchState = matchDoc;
    const previousStatsSnapshot = isCycleTransition ? null : workingStats;

    if (fenceToken !== null) {
      transition.nextMatchState.leaderFenceToken = Math.max(
        previousMatchState.leaderFenceToken ?? 0,
        fenceToken
      );
    }

    // Persist atomically before emitting ANY events.
    if (supportsTransactions(mongoose.connection)) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          await Ball.create([transition.ball], { session });

          await InningsStats.findOneAndUpdate(
            {
              matchId: this.matchId,
              matchCycle: transition.updatedInningsStats.matchCycle,
              innings: transition.updatedInningsStats.innings,
            },
            { $set: transition.updatedInningsStats },
            { upsert: true, session }
          );

          if (transition.nextInningsStats) {
            await InningsStats.findOneAndUpdate(
              {
                matchId: this.matchId,
                matchCycle: transition.nextInningsStats.matchCycle,
                innings: transition.nextInningsStats.innings,
              },
              { $set: transition.nextInningsStats },
              { upsert: true, session }
            );
          }

          await Match.findOneAndUpdate(
            { matchId: this.matchId },
            {
              $set:
                fenceToken !== null
                  ? { ...transition.nextMatchState, leaderFenceToken: fenceToken }
                  : transition.nextMatchState,
            },
            { upsert: true, session }
          );
        });
      } finally {
        await session.endSession();
      }
    } else {
      // Standalone MongoDB fallback: insert immutable Ball first (unique matchId + seq),
      // then update bounded InningsStats and Match with explicit compensating rollback.
      const createdBall = await Ball.create(transition.ball);
      let updatedPrimaryStats = false;
      let createdNextInningsStats = false;

      try {
        await InningsStats.findOneAndUpdate(
          {
            matchId: this.matchId,
            matchCycle: transition.updatedInningsStats.matchCycle,
            innings: transition.updatedInningsStats.innings,
          },
          { $set: transition.updatedInningsStats },
          { upsert: true }
        );
        updatedPrimaryStats = true;

        if (transition.nextInningsStats) {
          await InningsStats.findOneAndUpdate(
            {
              matchId: this.matchId,
              matchCycle: transition.nextInningsStats.matchCycle,
              innings: transition.nextInningsStats.innings,
            },
            { $set: transition.nextInningsStats },
            { upsert: true }
          );
          createdNextInningsStats = true;
        }

        const updatedMatch = await Match.findOneAndUpdate(
          { matchId: this.matchId, lastSeq: previousMatchState.lastSeq },
          {
            $set:
              fenceToken !== null
                ? { ...transition.nextMatchState, leaderFenceToken: fenceToken }
                : transition.nextMatchState,
          },
          { new: true }
        );

        if (!updatedMatch) {
          throw new Error('Optimistic concurrency conflict while updating match state');
        }
      } catch (writeError) {
        // Compensate so no orphan ball or partial scoreboard update remains.
        await Ball.deleteOne({ _id: createdBall._id }).catch(() => {});

        if (createdNextInningsStats && transition.nextInningsStats) {
          await InningsStats.deleteOne({
            matchId: this.matchId,
            matchCycle: transition.nextInningsStats.matchCycle,
            innings: transition.nextInningsStats.innings,
          }).catch(() => {});
        }

        if (updatedPrimaryStats) {
          if (previousStatsSnapshot) {
            await InningsStats.replaceOne(
              { _id: previousStatsSnapshot._id },
              previousStatsSnapshot
            ).catch(() => {});
          } else {
            await InningsStats.deleteOne({
              matchId: this.matchId,
              matchCycle: transition.updatedInningsStats.matchCycle,
              innings: transition.updatedInningsStats.innings,
            }).catch(() => {});
          }
        }

        throw writeError;
      }
    }

    // Update local telemetry after commit.
    this._lastTickAt = new Date();
    this._ticksCompleted += 1;

    const committedBall = formatBall(transition.ball);
    const committedScoreboard = formatScoreboard(transition.nextMatchState);
    const ballEventPayload = {
      type: 'ball',
      matchId: this.matchId,
      matchCycle: committedBall.matchCycle,
      innings: committedBall.innings,
      over: committedBall.over,
      seq: committedBall.seq,
      ball: committedBall,
      scoreboard: committedScoreboard,
      status: transition.nextMatchState.status,
      target: transition.nextMatchState.target,
      result: transition.nextMatchState.result,
    };

    // Record durable outbox entry for Redis-disconnection reconciliation (best-effort; Ball is authoritative).
    await OutboxEvent.create({
      matchId: this.matchId,
      eventName: 'ball:created',
      seq: committedBall.seq,
      payload: ballEventPayload,
      published: !this.publisher,
      publishedAt: !this.publisher ? new Date() : null,
    }).catch(() => {});

    // Emit events strictly AFTER persistence succeeds.
    if (cycleStartedEvent) {
      this._emit('cycle:started', cycleStartedEvent);
    }

    this._emit('ball:created', ballEventPayload);

    if (transition.events.overCompleted) {
      this._emit('over:completed', {
        matchId: this.matchId,
        matchCycle: committedBall.matchCycle,
        innings: committedBall.innings,
        over: transition.events.completedOver,
        seq: committedBall.seq,
        scoreboard: committedScoreboard,
      });
    }

    if (transition.events.inningsCompleted) {
      this._emit('innings:completed', {
        matchId: this.matchId,
        matchCycle: committedBall.matchCycle,
        innings: committedBall.innings,
        seq: committedBall.seq,
        summary: transition.events.innings1Summary,
        target: transition.nextMatchState.target,
      });
    }

    if (transition.events.matchCompleted) {
      this._emit('match:completed', {
        matchId: this.matchId,
        matchCycle: committedBall.matchCycle,
        seq: committedBall.seq,
        result: transition.events.result,
      });
    }

    return {
      ball: committedBall,
      match: transition.nextMatchState,
      events: transition.events,
    };
  }
}

export const demoSimulator = new MatchSimulator();
