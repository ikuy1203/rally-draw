import type { MatchMode, Round } from '@/domain';
import { isDefaultPlayerName } from '../labels';
import { arraysEqual } from '../playerValidation';
import {
  bytesToBase64Url,
  MAX_SHARE_ENCODED_LENGTH,
  SHARE_WIRE_VERSION,
  type SharedPlayerSnapshot,
  type SharedSessionSnapshot,
} from './common';
import { normalizeSnapshotForEncode } from './normalize';

type CompactPlayerEntry = number | string | readonly (string | number | null)[];

function encodeCompactPlayer(player: SharedPlayerSnapshot): CompactPlayerEntry {
  const hasDefaultName = isDefaultPlayerName(player.name, player.number);
  const isDefaultIdentity =
    player.id === `p${player.number}` &&
    hasDefaultName &&
    player.active &&
    player.joinedAtRound === undefined &&
    player.gamesOffset === undefined;

  if (isDefaultIdentity) {
    if (player.tier === 'B') {
      return player.number;
    }

    if (player.tier === 'A' || player.tier === 'C') {
      return `${player.number}${player.tier}`;
    }
  }

  const tuple: (string | number | null)[] = [
    player.id === `p${player.number}` ? '' : player.id,
    player.number,
    hasDefaultName ? '' : player.name,
    player.tier ?? '',
    player.active ? 1 : 0,
  ];

  if (player.gamesOffset !== undefined) {
    tuple.push(player.joinedAtRound ?? null, player.gamesOffset);
  } else if (player.joinedAtRound !== undefined) {
    tuple.push(player.joinedAtRound);
  }

  return tuple;
}

type CompactMatchTuple = readonly [
  number,
  readonly (number | string)[],
  readonly (number | string)[],
];

type CompactRoundEntry =
  | string
  | readonly [string, string | readonly (number | string)[]]
  | readonly [readonly CompactMatchTuple[], readonly (number | string)[]];

function encodeCompactRounds(
  rounds: readonly Round[],
  players: readonly SharedPlayerSnapshot[],
  mode: MatchMode,
): CompactRoundEntry[] {
  const playerIndexById = new Map<string, number>();

  for (let idx = 0; idx < players.length; idx += 1) {
    const player = players[idx];

    if (player) {
      playerIndexById.set(player.id, idx);
    }
  }

  const expectedTeamSize = mode === 'doubles' ? 2 : 1;

  return rounds.map((round) => {
    const playingSet = new Set<string>();
    let canUseCompactMatchString = true;

    for (const match of round.matches) {
      if (
        match.teamA.playerIds.length !== expectedTeamSize ||
        match.teamB.playerIds.length !== expectedTeamSize
      ) {
        canUseCompactMatchString = false;
      }

      for (const id of [...match.teamA.playerIds, ...match.teamB.playerIds]) {
        playingSet.add(id);

        if (!playerIndexById.has(id)) {
          canUseCompactMatchString = false;
        }
      }
    }

    if (canUseCompactMatchString) {
      const matchStr = round.matches
        .map((match) => {
          const courtDigit = match.courtId.slice(1);
          const teamDigits = [
            ...match.teamA.playerIds,
            ...match.teamB.playerIds,
          ]
            .map((id) => playerIndexById.get(id)!.toString(36))
            .join('');

          return `${courtDigit}${teamDigits}`;
        })
        .join('');

      const defaultRest = players
        .filter((p) => p.active && !playingSet.has(p.id))
        .map((p) => p.id);

      if (arraysEqual(round.restingPlayerIds, defaultRest)) {
        return matchStr;
      }

      if (round.restingPlayerIds.every((id) => playerIndexById.has(id))) {
        const restStr = round.restingPlayerIds
          .map((id) => playerIndexById.get(id)!.toString(36))
          .join('');

        return [matchStr, restStr];
      }

      return [
        matchStr,
        round.restingPlayerIds.map((id) => playerIndexById.get(id) ?? id),
      ];
    }

    const encodedMatches: CompactMatchTuple[] = round.matches.map((match) => [
      Number(match.courtId.slice(1)),
      match.teamA.playerIds.map((id) => playerIndexById.get(id) ?? id),
      match.teamB.playerIds.map((id) => playerIndexById.get(id) ?? id),
    ]);
    const encodedRest = round.restingPlayerIds.map(
      (id) => playerIndexById.get(id) ?? id,
    );

    return [encodedMatches, encodedRest];
  });
}

/**
 * Normalizes and clamps snapshot fields into the compact base64url wire
 * format (`w: 1`).
 *
 * - Ignores non-record `players` entries, truncates beyond `MAX_PLAYERS`, and
 *   strips `joinedAtRound`/`gamesOffset` whenever valid non-empty `rounds` are
 *   absent.
 * - Drops explicit invalid, incomplete (when playable courts > 0), empty, or
 *   truncated-player-referencing `rounds` together with top-level `scores`,
 *   resetting `currentRoundIndex` to `0`.
 * - Seed-only snapshots (`rounds: undefined`) preserve `scores` and
 *   `currentRoundIndex`.
 *
 * Throws an `Error` if the encoded string exceeds `MAX_SHARE_ENCODED_LENGTH`.
 */
export function encodeSessionShare(snapshot: SharedSessionSnapshot): string {
  const normalized = normalizeSnapshotForEncode(snapshot);
  const wire: Record<string, unknown> = {
    w: SHARE_WIRE_VERSION,
    c: [
      normalized.config.mode === 'singles' ? 1 : 0,
      normalized.config.courtIds.map((courtId) => Number(courtId.slice(1))),
      normalized.config.targetRounds,
      normalized.config.timerSeconds,
      normalized.config.balanceTiers ? 1 : 0,
      normalized.config.seed,
    ],
    p: normalized.players.map(encodeCompactPlayer),
    i: normalized.currentRoundIndex,
  };

  if (normalized.rounds !== undefined) {
    wire['r'] = encodeCompactRounds(
      normalized.rounds,
      normalized.players,
      normalized.config.mode,
    );
  }

  if (normalized.scores !== undefined) {
    const compactScores: Record<string, readonly [number, number]> = {};

    for (const [matchId, entry] of Object.entries(normalized.scores)) {
      compactScores[matchId] = [entry.a, entry.b];
    }

    wire['s'] = compactScores;
  }

  const json = JSON.stringify(wire);
  const bytes = new TextEncoder().encode(json);
  const encoded = bytesToBase64Url(bytes);

  if (encoded.length > MAX_SHARE_ENCODED_LENGTH) {
    throw new Error('Encoded session share exceeds maximum allowed length');
  }

  return encoded;
}
