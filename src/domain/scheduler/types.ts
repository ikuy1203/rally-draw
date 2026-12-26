import type { MatchMode, Player } from '../types';

export interface PairIndexMatch {
  readonly teamA: readonly number[];
  readonly teamB: readonly number[];
}

export interface RoundCandidatesPartition {
  readonly mandatory: readonly number[];
  readonly boundaryPool: readonly number[];
  readonly boundaryNeed: number;
}

export interface DenseHistory {
  readonly playerCount: number;
  readonly activePlayers: readonly Player[];
  readonly playerIndexById: ReadonlyMap<string, number>;
  readonly tierScores: Int32Array;
  readonly offsets: Int32Array;
  readonly scheduledGames: Int32Array;
  readonly consecutiveSitOuts: Int32Array;
  readonly consecutivePlays: Int32Array;
  readonly multiSitOutCounts: Int32Array;
  readonly partnerCounts: Int32Array;
  readonly opponentCounts: Int32Array;
  readonly coAppearanceCounts: Int32Array;
  readonly lastRoundPartners: Uint8Array;
  readonly lastRoundOpponents: Uint8Array;
  readonly lastPartnerRound: Int32Array;
  readonly lastOpponentRound: Int32Array;
  readonly pastQuartetMasks: number[];
  readonly pastQuartetRounds: number[];
  readonly pastQuartetPlayers: number[];
  readonly tripleCostTable: Int32Array;
  readonly partnerCostTable: Int32Array;
  readonly opponentCostTable: Int32Array;
  readonly playerSelectDelta: Int32Array;
  // Per-history buffer for 1- and 2-court solvers to avoid heap allocations
  // without sharing mutable module-level state across calls.
  readonly scratchQuartet: Int32Array;
  readonly mode: MatchMode;
  readonly balanceTiers: boolean;
  overMaxSitOutEvents: number;
  backToBackPartnerEvents: number;
  backToBackSinglesOpponentEvents: number;
  quartetSame4Events: number;
  quartetSame3Events: number;
  tierImbalanceSqSum: number;
}
