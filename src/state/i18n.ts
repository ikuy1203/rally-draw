import type { CourtId, Player } from '../domain';

const COURT_NAMES: Record<CourtId, string> = {
  C1: '第1コート',
  C2: '第2コート',
  C3: '第3コート',
  C4: '第4コート',
  C5: '第5コート',
  C6: '第6コート',
};

export function formatCourtName(courtId: CourtId): string {
  return COURT_NAMES[courtId];
}

export function formatDefaultPlayerName(num: number): string {
  return `メンバー ${num}`;
}

export function isDefaultPlayerName(name: string, num: number): boolean {
  return name === `メンバー ${num}` || name === `Player ${num}`;
}

export function isDefaultPlayerLabel(
  player: Pick<Player, 'number' | 'name'>,
): boolean {
  return player.number > 0 && isDefaultPlayerName(player.name, player.number);
}

export function formatPlayerDisplayName(
  player: Pick<Player, 'number' | 'name'>,
): string {
  if (isDefaultPlayerLabel(player)) {
    return formatDefaultPlayerName(player.number);
  }

  return player.name;
}

export function formatPlayerLabel(
  player: Pick<Player, 'number' | 'name'>,
): string {
  if (player.number <= 0) {
    return player.name;
  }

  if (isDefaultPlayerLabel(player)) {
    return `#${player.number}`;
  }

  return `#${player.number} ${player.name}`;
}

export function formatPlayerAccessibleLabel(
  player: Pick<Player, 'number' | 'name'>,
): string {
  if (player.number <= 0) {
    return player.name;
  }

  return `#${player.number} ${formatPlayerDisplayName(player)}`;
}

export function resolvePlayerById(
  playerById: ReadonlyMap<string, Player>,
  id: string,
): Player {
  return (
    playerById.get(id) ?? {
      id,
      number: 0,
      name: id,
      active: false,
    }
  );
}

export interface Translations {
  readonly errorBoundary: {
    readonly title: string;
    readonly description: string;
    readonly resetCta: string;
    readonly reloadCta: string;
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

export const COPY: Translations = {
  errorBoundary: {
    title: 'エラーが発生しました',
    description:
      '予期しないエラーにより画面を表示できません。セッションをリセットして復旧できます。',
    resetCta: 'セッションをリセット',
    reloadCta: '再読み込み',
  },
  share: {
    modalTitle: 'セッションを共有',
    modalDescription:
      'QRコードを読み取るかURLをコピーして、現在の対戦表・メンバー・スコアを参加者と共有できます。',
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
      '現在進行中のセッション（スコア・メンバー・設定）は共有されたデータに置き換わります。読み込み後に「元に戻す」こともできます。',
    confirmImportCta: '読み込む',
    cancelImportCta: '今のまま続ける',
    undoImportCta: '元に戻す',
    restoredBanner: '直前のセッションに戻しました',
  },
};
