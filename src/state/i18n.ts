export type Locale = 'ja' | 'en';

export interface Translations {
  readonly nav: {
    readonly ariaLabel: string;
    readonly matches: string;
    readonly players: string;
    readonly history: string;
    readonly setup: string;
  };
  readonly header: {
    readonly toggleTheme: string;
    readonly lightMode: string;
    readonly darkMode: string;
    readonly toggleLocale: string;
    readonly shareSession: string;
    readonly formatActiveSummary: (players: number, courts: number) => string;
  };
  readonly errorBoundary: {
    readonly title: string;
    readonly description: string;
    readonly resetCta: string;
    readonly reloadCta: string;
  };
  readonly setup: {
    readonly title: string;
    readonly formatTitle: string;
    readonly doubles: string;
    readonly singles: string;
    readonly formatHintDoubles: string;
    readonly formatHintSingles: string;
    readonly playersTitle: string;
    readonly playersRange: string;
    readonly decreasePlayers: string;
    readonly increasePlayers: string;
    readonly playersSliderLabel: string;
    readonly formatPlayerCount: (count: number) => string;
    readonly courtsTitle: string;
    readonly courtsHint: string;
    readonly courtActive: string;
    readonly courtUnselected: string;
    readonly courtStandbyInsufficient: string;
    readonly selectAllCourts: string;
    readonly recommendedCourts: string;
    readonly clearCourts: string;
    readonly formatActiveCourts: (active: number, selected: number) => string;
    readonly sessionSettingsTitle: string;
    readonly targetRoundsLabel: string;
    readonly targetRoundsHint: string;
    readonly decreaseRounds: string;
    readonly increaseRounds: string;
    readonly formatRoundsCount: (count: number) => string;
    readonly timerDurationLabel: string;
    readonly formatTimerMinutes: (minutes: number) => string;
    readonly balanceTiersLabel: string;
    readonly balanceTiersHint: string;
    readonly startCta: string;
    readonly resetSessionCta: string;
    readonly confirmResetSession: string;
    readonly formatInsufficientPlayers: (needed: number) => string;
    readonly noCourtsWarning: string;
    readonly confirmModeChange: string;
    readonly confirmModeChangeCta: string;
  };
  readonly match: {
    readonly title: string;
    readonly formatRoundTab: (roundNumber: number) => string;
    readonly formatRoundStatus: (current: number, total: number) => string;
    readonly prevRound: string;
    readonly nextRound: string;
    readonly extendRounds: string;
    readonly reshuffle: string;
    readonly reshuffleHint: string;
    readonly timerTitle: string;
    readonly timerRemaining: string;
    readonly timerPlay: string;
    readonly timerPause: string;
    readonly timerReset: string;
    readonly timerPresets: {
      readonly m5: string;
      readonly m7: string;
      readonly m10: string;
      readonly m12: string;
    };
    readonly timeUpBanner: string;
    readonly doublesBadge: string;
    readonly singlesBadge: string;
    readonly vs: string;
    readonly teamA: string;
    readonly teamB: string;
    readonly net: string;
    readonly recordScore: string;
    readonly editScore: string;
    readonly clearScore: string;
    readonly scoreSave: string;
    readonly scoreCancel: string;
    readonly formatScoreDialogTitle: (courtId: string) => string;
    readonly tapToHighlightHint: string;
    readonly clearHighlight: string;
    readonly waitingQueueTitle: string;
    readonly pausedBadge: string;
    readonly formatConsecutiveRests: (count: number) => string;
    readonly formatGamesPlayed: (count: number) => string;
    readonly formatWaitingCount: (count: number) => string;
    readonly noWaitingPlayers: string;
    readonly emptyTitle: string;
    readonly emptyDescription: string;
    readonly goToSetupCta: string;
    readonly goToPlayersCta: string;
    readonly finalRoundReached: string;
  };
  readonly players: {
    readonly title: string;
    readonly formatSummary: (active: number, total: number) => string;
    readonly addPlaceholder: string;
    readonly addInputLabel: string;
    readonly tierLabel: string;
    readonly addButton: string;
    readonly maxPlayersReached: string;
    readonly lateJoinHint: string;
    readonly formatNameInputLabel: (playerNumber: number) => string;
    readonly formatTierAriaLabel: (name: string, tier: string) => string;
    readonly statusActive: string;
    readonly statusBreak: string;
    readonly formatToggleStatusAria: (name: string, active: boolean) => string;
    readonly removePlayer: string;
    readonly formatRemovePlayerAria: (name: string) => string;
    readonly resetNamesButton: string;
    readonly formatPlayerRecord: (games: number, rests: number) => string;
  };
  readonly history: {
    readonly title: string;
    readonly leaderboardTitle: string;
    readonly colRank: string;
    readonly colPlayer: string;
    readonly colGames: string;
    readonly colWinLoss: string;
    readonly colWinRate: string;
    readonly colPointDiff: string;
    readonly completedMatchesTitle: string;
    readonly noCompletedMatches: string;
    readonly editScore: string;
    readonly formatCompletedCount: (count: number) => string;
    readonly fairnessTitle: string;
    readonly fairnessHealthy: string;
    readonly fairnessNeedsAttention: string;
    readonly metricGamesSpread: string;
    readonly metricMaxConsecutiveRest: string;
    readonly metricPairCoverage: string;
    readonly metricOpponentSpread: string;
    readonly metricBackToBackPartner: string;
    readonly metricDuplicateCheck: string;
    readonly none: string;
    readonly detected: string;
    readonly formatGamesSpreadDiff: (spread: number) => string;
    readonly formatGamesSpreadAdjusted: (spread: number) => string;
    readonly formatAllowedConsecutiveRest: (limit: number) => string;
    readonly formatOpponentSubMetric: (
      coveragePct: number,
      maxRepeat: number,
    ) => string;
    readonly formatFairnessScope: (rounds: number) => string;
    readonly playerGamesRestsTitle: string;
    readonly legendGames: string;
    readonly legendRests: string;
    readonly formatTotalRoundsBadge: (rounds: number) => string;
  };
  readonly share: {
    readonly modalTitle: string;
    readonly modalDescription: string;
    readonly copyUrlButton: string;
    readonly copiedToast: string;
    readonly copyFailedToast: string;
    readonly closeButton: string;
    readonly importedBanner: string;
    readonly invalidShareBanner: string;
    readonly dismiss: string;
    readonly encodeFailedNotice: string;
    readonly qrTooLongNotice: string;
    readonly confirmImportTitle: string;
    readonly confirmImportDescription: string;
    readonly confirmImportCta: string;
    readonly cancelImportCta: string;
    readonly undoImportCta: string;
    readonly restoredBanner: string;
  };
}

const ja: Translations = {
  nav: {
    ariaLabel: 'メインナビゲーション',
    matches: '対戦表',
    players: '名簿',
    history: '成績・履歴',
    setup: '設定',
  },
  header: {
    toggleTheme: '体育館ダークモード切替',
    lightMode: 'ライトモード',
    darkMode: 'ダークモード',
    toggleLocale: '言語切替 (JP / EN)',
    shareSession: 'セッションを共有',
    formatActiveSummary: (players, courts) => `${players}名・${courts}面`,
  },
  errorBoundary: {
    title: 'エラーが発生しました',
    description:
      '予期しないエラーにより画面を表示できません。セッションをリセットして復旧できます。',
    resetCta: 'セッションをリセット',
    reloadCta: '再読み込み',
  },
  setup: {
    title: '試合設定',
    formatTitle: '試合形式',
    doubles: 'ダブルス',
    singles: 'シングルス',
    formatHintDoubles: '1コートあたり4名',
    formatHintSingles: '1コートあたり2名',
    playersTitle: '参加人数',
    playersRange: '2〜24名まで設定可能',
    decreasePlayers: '参加人数を減らす',
    increasePlayers: '参加人数を増やす',
    playersSliderLabel: '参加人数スライダー',
    formatPlayerCount: (count) => `${count}名`,
    courtsTitle: '使用コート',
    courtsHint: '使用するコート（C1〜C6）を選択',
    courtActive: '使用中',
    courtUnselected: '未選択',
    courtStandbyInsufficient: '待機（人数不足）',
    selectAllCourts: '全選択',
    recommendedCourts: '推奨コート',
    clearCourts: '解除',
    formatActiveCourts: (active, selected) =>
      `${active}面稼働（${selected}面選択）`,
    sessionSettingsTitle: '試合数・タイマー・バランス',
    targetRoundsLabel: '試合数',
    targetRoundsHint: '全員の出場数を均等に編成',
    decreaseRounds: '試合数を減らす',
    increaseRounds: '試合数を増やす',
    formatRoundsCount: (count) => `${count}試合`,
    timerDurationLabel: 'タイマー',
    formatTimerMinutes: (minutes) => `${minutes}分`,
    balanceTiersLabel: 'レベルバランス考慮',
    balanceTiersHint: 'ランク（A/B/C）の偏りを抑えて対戦を組みます',
    startCta: '試合開始',
    resetSessionCta: 'セッションを初期化',
    confirmResetSession:
      '現在の対戦表・スコア・名簿を初期状態にリセットしますか？',
    formatInsufficientPlayers: (needed) =>
      `試合開始にはあと${needed}名の参加者が必要です`,
    noCourtsWarning: '少なくとも1つのコートを選択してください',
    confirmModeChange:
      '試合形式を変更すると現在記録されているスコアがリセットされます。変更しますか？',
    confirmModeChangeCta: '形式を変更',
  },
  match: {
    title: '対戦表',
    formatRoundTab: (roundNumber) => `第${roundNumber}試合`,
    formatRoundStatus: (current, total) => `第${current}試合 / 全${total}試合`,
    prevRound: '前の試合',
    nextRound: '次の試合',
    extendRounds: '+5試合追加',
    reshuffle: '再抽選',
    reshuffleHint: '記録済みスコアを残して未実施の対戦を再抽選します',
    timerTitle: '試合タイマー',
    timerRemaining: '残り時間',
    timerPlay: '開始',
    timerPause: '一時停止',
    timerReset: 'リセット',
    timerPresets: {
      m5: '5分',
      m7: '7分',
      m10: '10分',
      m12: '12分',
    },
    timeUpBanner: '時間終了！次の試合へ進んでください',
    doublesBadge: 'ダブルス',
    singlesBadge: 'シングルス',
    vs: 'VS',
    teamA: 'チームA',
    teamB: 'チームB',
    net: 'ネット',
    recordScore: 'スコア記録',
    editScore: 'スコア編集',
    clearScore: 'スコア削除',
    scoreSave: '保存',
    scoreCancel: 'キャンセル',
    formatScoreDialogTitle: (courtId) => `${courtId} スコア記録`,
    tapToHighlightHint: '名前をタップでプレイヤーを強調表示',
    clearHighlight: '強調表示を解除',
    waitingQueueTitle: '待機・休憩中',
    pausedBadge: '休憩中',
    formatConsecutiveRests: (count) => `${count}連続休憩`,
    formatGamesPlayed: (count) => `${count}試合`,
    formatWaitingCount: (count) => `${count}名`,
    noWaitingPlayers: '待機中のプレイヤーはいません',
    emptyTitle: '人数またはコートが不足しています',
    emptyDescription:
      '参加人数を増やすか、使用コートを1面以上選択してください。',
    goToSetupCta: '設定を開く',
    goToPlayersCta: '名簿を開く',
    finalRoundReached: '最終試合に到達しました',
  },
  players: {
    title: '名簿',
    formatSummary: (active, total) => `参加中 ${active} / 全${total}名`,
    addPlaceholder: '途中参加の名前を入力',
    addInputLabel: '新規プレイヤー名',
    tierLabel: 'レベル',
    addButton: '追加',
    maxPlayersReached: '最大人数（24名）に達しています',
    lateJoinHint:
      '途中参加者は既存メンバーと公平な試合数になるよう編入されます',
    formatNameInputLabel: (playerNumber) => `プレイヤー${playerNumber}の名前`,
    formatTierAriaLabel: (name, tier) => `${name}のレベル ${tier}`,
    statusActive: '参加中',
    statusBreak: '休憩中',
    formatToggleStatusAria: (name, active) =>
      active ? `${name}を休憩中にする` : `${name}を参加中に戻す`,
    removePlayer: '削除',
    formatRemovePlayerAria: (name) => `${name}を削除`,
    resetNamesButton: '名前をリセット',
    formatPlayerRecord: (games, rests) => `${games}試合 / ${rests}休`,
  },
  history: {
    title: '成績・履歴',
    leaderboardTitle: '順位表',
    colRank: '順位',
    colPlayer: 'プレイヤー',
    colGames: '試合',
    colWinLoss: '勝-敗',
    colWinRate: '勝率',
    colPointDiff: '得失点差',
    completedMatchesTitle: '記録済みスコア',
    noCompletedMatches: '記録済みのスコアはまだありません',
    editScore: 'スコア編集',
    formatCompletedCount: (count) => `${count}試合`,
    fairnessTitle: '公平性チェック',
    fairnessHealthy: '均等良好',
    fairnessNeedsAttention: '偏りあり',
    metricGamesSpread: '試合数差',
    metricMaxConsecutiveRest: '最大連続休憩',
    metricPairCoverage: 'ペア網羅率',
    metricOpponentSpread: '対戦相手の分散',
    metricBackToBackPartner: '連続同一ペア',
    metricDuplicateCheck: '同試合内重複',
    none: 'なし',
    detected: 'あり',
    formatGamesSpreadDiff: (spread) => `差 ${spread}`,
    formatGamesSpreadAdjusted: (spread) => `補正差 ${spread}`,
    formatAllowedConsecutiveRest: (limit) => `上限 ${limit}回`,
    formatOpponentSubMetric: (coveragePct, maxRepeat) =>
      `網羅 ${coveragePct}% · 最大${maxRepeat}回`,
    formatFairnessScope: (rounds) =>
      `対象: 全${rounds}ラウンド（途中参加・復帰補正含む）`,
    playerGamesRestsTitle: 'プレイヤー別 試合数 / 休憩数',
    legendGames: '試合',
    legendRests: '休憩',
    formatTotalRoundsBadge: (rounds) => `全${rounds}ラウンド編成`,
  },
  share: {
    modalTitle: 'セッションを共有',
    modalDescription:
      'QRコードを読み取るかURLをコピーして、現在の対戦表・名簿・スコアを参加者と共有できます。',
    copyUrlButton: 'URLをコピー',
    copiedToast: 'URLをコピーしました',
    copyFailedToast: 'URLのコピーに失敗しました',
    closeButton: '閉じる',
    importedBanner: '共有セッションを読み込みました',
    invalidShareBanner: '共有リンクのデータが無効または破損しています',
    dismiss: '閉じる',
    encodeFailedNotice: '共有URLの生成に失敗しました',
    qrTooLongNotice:
      'データ量が大きいためQRコードを表示できません。下のURLをコピーして共有してください。',
    confirmImportTitle: '共有セッションを読み込みますか？',
    confirmImportDescription:
      '現在進行中のセッション（スコア・名簿・設定）は共有されたデータに置き換わります。読み込み後に「元に戻す」こともできます。',
    confirmImportCta: '読み込む',
    cancelImportCta: '今のまま続ける',
    undoImportCta: '元に戻す',
    restoredBanner: '直前のセッションに戻しました',
  },
};

const en: Translations = {
  nav: {
    ariaLabel: 'Main navigation',
    matches: 'Matches',
    players: 'Players',
    history: 'History',
    setup: 'Setup',
  },
  header: {
    toggleTheme: 'Toggle gymnasium dark mode',
    lightMode: 'Light mode',
    darkMode: 'Dark mode',
    toggleLocale: 'Switch language (JP / EN)',
    shareSession: 'Share session',
    formatActiveSummary: (players, courts) =>
      `${players} ${players === 1 ? 'player' : 'players'} · ${courts} ${courts === 1 ? 'court' : 'courts'}`,
  },
  errorBoundary: {
    title: 'Something went wrong',
    description:
      'An unexpected error prevented this view from rendering. You can reset the session to recover.',
    resetCta: 'Reset Session',
    reloadCta: 'Reload',
  },
  setup: {
    title: 'Session Setup',
    formatTitle: 'Match Format',
    doubles: 'Doubles',
    singles: 'Singles',
    formatHintDoubles: '4 players per court',
    formatHintSingles: '2 players per court',
    playersTitle: 'Players',
    playersRange: '2 to 24 players supported',
    decreasePlayers: 'Decrease player count',
    increasePlayers: 'Increase player count',
    playersSliderLabel: 'Player count slider',
    formatPlayerCount: (count) =>
      count === 1 ? '1 player' : `${count} players`,
    courtsTitle: 'Courts',
    courtsHint: 'Select active courts (C1–C6)',
    courtActive: 'Active',
    courtUnselected: 'Unselected',
    courtStandbyInsufficient: 'Standby (Too few players)',
    selectAllCourts: 'Select All',
    recommendedCourts: 'Recommended',
    clearCourts: 'Clear',
    formatActiveCourts: (active, selected) =>
      `${active} active (${selected} selected)`,
    sessionSettingsTitle: 'Rounds, Timer & Balance',
    targetRoundsLabel: 'Target Rounds',
    targetRoundsHint: 'Balances games and rests evenly',
    decreaseRounds: 'Decrease target rounds',
    increaseRounds: 'Increase target rounds',
    formatRoundsCount: (count) => (count === 1 ? '1 round' : `${count} rounds`),
    timerDurationLabel: 'Timer',
    formatTimerMinutes: (minutes) => `${minutes}m`,
    balanceTiersLabel: 'Balance Skill Tiers',
    balanceTiersHint: 'Balances team strength across A, B, and C tiers',
    startCta: 'Start Matches',
    resetSessionCta: 'Reset Session',
    confirmResetSession:
      'Reset all matches, scores, and players back to defaults?',
    formatInsufficientPlayers: (needed) =>
      `Need ${needed} more ${needed === 1 ? 'player' : 'players'} to start a match`,
    noCourtsWarning: 'Select at least 1 court',
    confirmModeChange:
      'Switching match format will clear all recorded scores. Continue?',
    confirmModeChangeCta: 'Switch Format',
  },
  match: {
    title: 'Matches',
    formatRoundTab: (roundNumber) => `Round ${roundNumber}`,
    formatRoundStatus: (current, total) => `Round ${current} of ${total}`,
    prevRound: 'Prev',
    nextRound: 'Next',
    extendRounds: '+5 Rounds',
    reshuffle: 'Reshuffle',
    reshuffleHint:
      'Reshuffles unscored rounds while preserving recorded scores',
    timerTitle: 'Match Timer',
    timerRemaining: 'Time Left',
    timerPlay: 'Start',
    timerPause: 'Pause',
    timerReset: 'Reset',
    timerPresets: {
      m5: '5m',
      m7: '7m',
      m10: '10m',
      m12: '12m',
    },
    timeUpBanner: 'Time is up! Advance to the next round',
    doublesBadge: 'Doubles',
    singlesBadge: 'Singles',
    vs: 'VS',
    teamA: 'Team A',
    teamB: 'Team B',
    net: 'NET',
    recordScore: 'Record Score',
    editScore: 'Edit Score',
    clearScore: 'Clear Score',
    scoreSave: 'Save Score',
    scoreCancel: 'Cancel',
    formatScoreDialogTitle: (courtId) => `${courtId} Score`,
    tapToHighlightHint: 'Tap a player to highlight across courts',
    clearHighlight: 'Clear highlight',
    waitingQueueTitle: 'Waiting / On Break',
    pausedBadge: 'On Break',
    formatConsecutiveRests: (count) =>
      count === 1 ? '1 consec. rest' : `${count} consec. rests`,
    formatGamesPlayed: (count) =>
      count === 1 ? '1 match' : `${count} matches`,
    formatWaitingCount: (count) =>
      count === 1 ? '1 player' : `${count} players`,
    noWaitingPlayers: 'No players waiting this round',
    emptyTitle: 'Not enough players or courts',
    emptyDescription:
      'Add more active players or select at least one court to generate matches.',
    goToSetupCta: 'Go to Setup',
    goToPlayersCta: 'Go to Players',
    finalRoundReached: 'Final round reached',
  },
  players: {
    title: 'Players',
    formatSummary: (active, total) => `${active} active / ${total} total`,
    addPlaceholder: 'Add late-joiner name',
    addInputLabel: 'New player name',
    tierLabel: 'Tier',
    addButton: 'Add',
    maxPlayersReached: 'Maximum of 24 players reached',
    lateJoinHint:
      'Late joiners receive a fair games offset so court rotation stays balanced',
    formatNameInputLabel: (playerNumber) => `Player ${playerNumber} name`,
    formatTierAriaLabel: (name, tier) => `${name} skill tier ${tier}`,
    statusActive: 'Active',
    statusBreak: 'On Break',
    formatToggleStatusAria: (name, active) =>
      active ? `Set ${name} on break` : `Set ${name} active`,
    removePlayer: 'Remove',
    formatRemovePlayerAria: (name) => `Remove ${name}`,
    resetNamesButton: 'Reset Names',
    formatPlayerRecord: (games, rests) =>
      `${games} ${games === 1 ? 'match' : 'matches'} · ${rests} ${rests === 1 ? 'rest' : 'rests'}`,
  },
  history: {
    title: 'History',
    leaderboardTitle: 'Leaderboard',
    colRank: 'Rank',
    colPlayer: 'Player',
    colGames: 'MP',
    colWinLoss: 'W-L',
    colWinRate: 'Win%',
    colPointDiff: 'Diff',
    completedMatchesTitle: 'Completed Matches',
    noCompletedMatches: 'No recorded match scores yet',
    editScore: 'Edit Score',
    formatCompletedCount: (count) =>
      count === 1 ? '1 match' : `${count} matches`,
    fairnessTitle: 'Fairness Audit',
    fairnessHealthy: 'Balanced',
    fairnessNeedsAttention: 'Needs Attention',
    metricGamesSpread: 'Match Spread',
    metricMaxConsecutiveRest: 'Max Consec. Rest',
    metricPairCoverage: 'Pair Coverage',
    metricOpponentSpread: 'Opponent Variety',
    metricBackToBackPartner: 'Back-to-Back Pairs',
    metricDuplicateCheck: 'Intra-Round Duplicates',
    none: 'None',
    detected: 'Detected',
    formatGamesSpreadDiff: (spread) => `diff ${spread}`,
    formatGamesSpreadAdjusted: (spread) => `adj. diff ${spread}`,
    formatAllowedConsecutiveRest: (limit) => `limit ${limit}`,
    formatOpponentSubMetric: (coveragePct, maxRepeat) =>
      `${coveragePct}% cov · max ${maxRepeat}x`,
    formatFairnessScope: (rounds) =>
      `Scope: ${rounds} ${rounds === 1 ? 'round' : 'rounds'} (incl. join/break offsets)`,
    playerGamesRestsTitle: 'Games & Rests by Player',
    legendGames: 'Games',
    legendRests: 'Rests',
    formatTotalRoundsBadge: (rounds) =>
      `${rounds} ${rounds === 1 ? 'round' : 'rounds'} total`,
  },
  share: {
    modalTitle: 'Share Session',
    modalDescription:
      'Scan the QR code or copy the link to share the schedule, roster, and scores with players.',
    copyUrlButton: 'Copy URL',
    copiedToast: 'URL copied to clipboard',
    copyFailedToast: 'Failed to copy URL',
    closeButton: 'Close',
    importedBanner: 'Imported shared session',
    invalidShareBanner: 'Shared session link is invalid or corrupted',
    dismiss: 'Dismiss',
    encodeFailedNotice: 'Could not generate share URL',
    qrTooLongNotice:
      'Session data is too large for a QR code. Copy the URL below to share.',
    confirmImportTitle: 'Load shared session?',
    confirmImportDescription:
      'Your active session (scores, roster, and setup) will be replaced by the shared link. You can undo this right after importing.',
    confirmImportCta: 'Load Session',
    cancelImportCta: 'Keep Current',
    undoImportCta: 'Undo',
    restoredBanner: 'Restored previous session',
  },
};

export const translations: Record<Locale, Translations> = {
  ja,
  en,
};

export function getTranslations(locale: Locale): Translations {
  return translations[locale];
}
