export type MatchMode = 'doubles' | 'singles';

export type SkillTier = 'A' | 'B' | 'C';

export type CourtId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6';

export interface Player {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly tier?: SkillTier;
  readonly active: boolean;
  readonly joinedAtRound?: number;
  readonly gamesOffset?: number;
}

export interface Team {
  readonly playerIds: readonly [string] | readonly [string, string];
}

export interface MatchScore {
  readonly teamAScore: number;
  readonly teamBScore: number;
  readonly updatedAt: number;
}

export interface CourtMatch {
  readonly matchId: string;
  readonly courtId: CourtId;
  readonly teamA: Team;
  readonly teamB: Team;
  readonly score?: MatchScore;
}

export interface Round {
  readonly roundIndex: number;
  readonly matches: readonly CourtMatch[];
  readonly restingPlayerIds: readonly string[];
}

export interface SessionConfig {
  readonly mode: MatchMode;
  readonly courtIds: readonly CourtId[];
  readonly targetRounds: number;
  readonly timerSeconds: number;
  readonly balanceTiers: boolean;
  readonly seed: number;
}

export interface PlayerStats {
  readonly playerId: string;
  readonly gamesScheduled: number;
  readonly completedMatches: number;
  readonly restCount: number;
  readonly maxConsecutiveRests: number;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  readonly pointsFor: number;
  readonly pointsAgainst: number;
  readonly pointDiff: number;
  readonly winRate: number;
}

export interface FairnessMetrics {
  readonly minGames: number;
  readonly maxGames: number;
  readonly gamesSpread: number;
  readonly maxConsecutiveSitOuts: number;
  readonly allowedConsecutiveSitOuts: number;
  readonly backToBackPartnerRepeats: number;
  readonly uncoveredPartnerPairs: number;
  readonly totalPossiblePartnerPairs: number;
  readonly partnerCoverageRate: number;
  readonly uncoveredOpponentPairs: number;
  readonly totalPossibleOpponentPairs: number;
  readonly opponentCoverageRate: number;
  readonly maxPartnerPairCount: number;
  readonly maxOpponentPairCount: number;
  readonly hasIntraRoundDuplicate: boolean;
}
