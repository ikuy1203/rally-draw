import type { Player, Round } from '@/domain';
import { clampInt, MAX_PLAYER_NUMBER } from '../playerValidation';

export function collectReferencedPlayerIds(
  players: readonly Player[],
  rounds: readonly Round[],
): Set<string> {
  const ids = new Set<string>();

  for (const player of players) {
    ids.add(player.id);
  }

  for (const round of rounds) {
    for (const match of round.matches) {
      for (const id of match.teamA.playerIds) {
        ids.add(id);
      }

      for (const id of match.teamB.playerIds) {
        ids.add(id);
      }
    }

    for (const id of round.restingPlayerIds) {
      ids.add(id);
    }
  }

  return ids;
}

function extractNumericSuffix(id: string): number {
  const match = /^p(\d+)$/.exec(id);

  if (!match) {
    return 0;
  }

  const parsed = Number(match[1]);

  return Number.isFinite(parsed) ? parsed : 0;
}

export function computeMinNextPlayerSeq(
  players: readonly Player[],
  rounds: readonly Round[],
): number {
  let maxNumber = 0;

  for (const player of players) {
    if (player.number > maxNumber) {
      maxNumber = player.number;
    }

    maxNumber = Math.max(maxNumber, extractNumericSuffix(player.id));
  }

  for (const round of rounds) {
    for (const match of round.matches) {
      for (const id of match.teamA.playerIds) {
        maxNumber = Math.max(maxNumber, extractNumericSuffix(id));
      }

      for (const id of match.teamB.playerIds) {
        maxNumber = Math.max(maxNumber, extractNumericSuffix(id));
      }
    }

    for (const id of round.restingPlayerIds) {
      maxNumber = Math.max(maxNumber, extractNumericSuffix(id));
    }
  }

  return Math.min(MAX_PLAYER_NUMBER, maxNumber + 1);
}

export function collectUsedPlayerNumbers(
  players: readonly Player[],
): Set<number> {
  return new Set(players.map((player) => player.number));
}

export function createUniquePlayerId(
  existingAndHistoricalIds: Set<string>,
  usedNumbers: Set<number>,
  startingSeq: number,
): { id: string; number: number; nextSeq: number } {
  const start = clampInt(startingSeq, 1, MAX_PLAYER_NUMBER);
  let seq = start;

  while (
    seq <= MAX_PLAYER_NUMBER &&
    (existingAndHistoricalIds.has(`p${seq}`) || usedNumbers.has(seq))
  ) {
    seq += 1;
  }

  if (seq > MAX_PLAYER_NUMBER) {
    seq = 1;

    while (
      seq < start &&
      (existingAndHistoricalIds.has(`p${seq}`) || usedNumbers.has(seq))
    ) {
      seq += 1;
    }
  }

  const id = `p${seq}`;
  existingAndHistoricalIds.add(id);
  usedNumbers.add(seq);

  return {
    id,
    number: seq,
    nextSeq: seq < MAX_PLAYER_NUMBER ? seq + 1 : 1,
  };
}
