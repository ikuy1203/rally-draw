import { expect, type Locator, type Page, test } from '@playwright/test';

async function clearAppStorage(page: Page): Promise<void> {
  await page.goto('/settings');
  await page.evaluate(() => {
    window.localStorage.clear();
  });
  await page.reload();
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
}

async function assertElementNotCoveredByFixedChrome(
  page: Page,
  locator: Locator,
): Promise<void> {
  await locator.evaluate((el) => {
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
  });
  await expect(locator).toBeVisible();

  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (!box) {
    throw new Error('Expected element bounding box to exist');
  }

  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  const nav = page.getByRole('navigation');
  const navBox = await nav.boundingBox();
  expect(navBox).not.toBeNull();
  if (!navBox) {
    throw new Error('Expected bottom nav bounding box to exist');
  }

  // Element should sit completely above the fixed bottom navigation bar
  expect(box.y + box.height).toBeLessThanOrEqual(navBox.y + 1);

  // Hit-test the center of the control to verify no overlay (nav/CTA dock/header) covers it
  const hitResult = await locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const topEl = document.elementFromPoint(cx, cy);

    return topEl !== null && (el === topEl || el.contains(topEl));
  });

  expect(hitResult).toBe(true);
}

async function setTargetRounds(page: Page, target: number): Promise<void> {
  const roundsLabel = page.locator('span', { hasText: /^\d+試合$/ });
  const decBtn = page.getByRole('button', { name: '試合数を減らす' });
  const incBtn = page.getByRole('button', { name: '試合数を増やす' });

  for (let i = 0; i < 40; i += 1) {
    const text = (await roundsLabel.textContent()) ?? '';
    const match = /(\d+)試合/.exec(text);
    const current = match ? Number.parseInt(match[1] ?? '0', 10) : 0;

    if (current === target) {
      return;
    }

    if (current > target) {
      await decBtn.click();
    } else {
      await incBtn.click();
    }
  }

  throw new Error(`Failed to reach targetRounds=${target}`);
}

async function recordCourtScore(
  page: Page,
  courtId: string,
  teamAScore: number,
  teamBScore: number,
): Promise<void> {
  await page.getByRole('button', { name: `${courtId} スコア記録` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await dialog
    .getByRole('spinbutton', { name: 'チームA' })
    .fill(String(teamAScore));
  await dialog
    .getByRole('spinbutton', { name: 'チームB' })
    .fill(String(teamBScore));
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toHaveCount(0);
}

function normalizeMatchSignature(playerNames: readonly string[]): string {
  const teamA = playerNames.slice(0, 2).sort().join('&');
  const teamB = playerNames.slice(2, 4).sort().join('&');

  return [teamA, teamB].sort().join(' vs ');
}

async function readCourtNames(page: Page, courtId: string): Promise<string[]> {
  const pills = page
    .locator(`[data-court="${courtId}"]`)
    .locator('button[data-highlighted] span.truncate');
  const count = await pills.count();
  const names: string[] = [];

  for (let i = 0; i < count; i += 1) {
    names.push(((await pills.nth(i).textContent()) ?? '').trim());
  }

  return names;
}

test.describe('Rally Draw Mobile E2E', () => {
  test.beforeEach(async ({ page }) => {
    await clearAppStorage(page);
  });

  test('1. No FAB/Footer Overlap on 375x667 and zero horizontal overflow', async ({
    page,
  }) => {
    const currentViewport = page.viewportSize();
    if (!currentViewport || currentViewport.width !== 375) {
      await page.setViewportSize({ width: 375, height: 667 });
    }

    await page.goto('/settings');
    await expect(
      page.getByRole('heading', { level: 1, name: '試合設定' }),
    ).toBeVisible();

    await assertNoHorizontalOverflow(page);

    const playersSection = page.locator('section', {
      has: page.locator('#setup-players-heading'),
    });
    const tickLocator = playersSection
      .locator('span')
      .filter({ hasText: /^(2|8|16|24)$/ });
    await expect(tickLocator).toHaveCount(4);

    const sectionBox = await playersSection.boundingBox();
    expect(sectionBox).not.toBeNull();
    const tickBoxes = await Promise.all(
      [0, 1, 2, 3].map((i) => tickLocator.nth(i).boundingBox()),
    );
    for (const tb of tickBoxes) {
      expect(tb).not.toBeNull();
      if (tb && sectionBox) {
        expect(tb.x).toBeGreaterThanOrEqual(sectionBox.x);
        expect(tb.x + tb.width).toBeLessThanOrEqual(
          sectionBox.x + sectionBox.width + 1,
        );
      }
    }
    for (let i = 0; i < tickBoxes.length - 1; i += 1) {
      const current = tickBoxes[i];
      const next = tickBoxes[i + 1];
      if (current && next) {
        expect(current.x + current.width).toBeLessThan(next.x);
      }
    }

    const c4 = page.locator('[data-court-id="C4"]');
    const c5 = page.locator('[data-court-id="C5"]');
    const c6 = page.locator('[data-court-id="C6"]');
    const startCta = page.getByRole('button', { name: '試合開始' });

    await assertElementNotCoveredByFixedChrome(page, c4);
    await assertElementNotCoveredByFixedChrome(page, c5);
    await assertElementNotCoveredByFixedChrome(page, c6);

    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    const ctaBox = await startCta.boundingBox();
    const navBox = await page.getByRole('navigation').boundingBox();
    expect(ctaBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    if (ctaBox && navBox) {
      expect(ctaBox.y + ctaBox.height).toBeLessThanOrEqual(navBox.y + 1);
    }

    await assertElementNotCoveredByFixedChrome(page, startCta);

    const c4Box = await c4.boundingBox();
    const c5Box = await c5.boundingBox();
    const c6Box = await c6.boundingBox();
    expect(c4Box).not.toBeNull();
    expect(c5Box).not.toBeNull();
    expect(c6Box).not.toBeNull();
    if (c4Box && c5Box && c6Box && ctaBox) {
      expect(c4Box.y + c4Box.height).toBeLessThanOrEqual(ctaBox.y);
      expect(c5Box.y + c5Box.height).toBeLessThanOrEqual(ctaBox.y);
      expect(c6Box.y + c6Box.height).toBeLessThanOrEqual(ctaBox.y);
    }

    await c4.scrollIntoViewIfNeeded();
    await c4.click();
    await expect(c4).toHaveAttribute('aria-pressed', 'true');

    await startCta.click();
    await expect(page).toHaveURL(/\/match$/);
    await assertNoHorizontalOverflow(page);
  });

  test('2. Court ID Accuracy (C2 & C4 only) & Waiting Queue for 9 players', async ({
    page,
  }) => {
    await page.goto('/settings');

    await page.getByRole('button', { name: '参加人数を増やす' }).click();
    await expect(page.getByText('9名', { exact: true })).toBeVisible();

    const c1 = page.locator('[data-court-id="C1"]');
    const c2 = page.locator('[data-court-id="C2"]');
    const c4 = page.locator('[data-court-id="C4"]');

    await c1.click();
    await expect(c1).toHaveAttribute('data-court-state', 'unselected');
    await expect(c2).toHaveAttribute('data-court-state', 'active');

    await c4.click();
    await expect(c4).toHaveAttribute('data-court-state', 'active');
    await expect(
      page.getByText('2面稼働（2面選択）', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: '試合開始' }).click();
    await expect(page).toHaveURL(/\/match$/);

    await expect(page.locator('[data-court="C2"]')).toBeVisible();
    await expect(page.locator('[data-court="C4"]')).toBeVisible();
    await expect(page.locator('[data-court="C1"]')).toHaveCount(0);
    await expect(page.getByText('Court 1')).toHaveCount(0);

    const queueSection = page
      .getByRole('heading', { name: '待機・休憩中' })
      .locator('xpath=ancestor::section[1]');
    await expect(queueSection).toBeVisible();
    await expect(queueSection.getByText('1名', { exact: true })).toBeVisible();
    await expect(queueSection.getByRole('button')).toHaveCount(1);
    await expect(
      queueSection.getByText('1連続休憩', { exact: true }),
    ).toBeVisible();
  });

  test('3. 4-Player Doubles 1-Court Rotation generates 3 distinct rounds without early wrap', async ({
    page,
  }) => {
    await page.goto('/settings');

    await page.getByRole('button', { name: '4', exact: true }).click();
    await expect(page.getByText('4名', { exact: true })).toBeVisible();

    const c2 = page.locator('[data-court-id="C2"]');
    await c2.click();
    await expect(c2).toHaveAttribute('data-court-state', 'unselected');
    await expect(page.locator('[data-court-id="C1"]')).toHaveAttribute(
      'data-court-state',
      'active',
    );

    await setTargetRounds(page, 3);
    await page.getByRole('button', { name: '試合開始' }).click();
    await expect(page).toHaveURL(/\/match$/);

    const tabs = page.getByRole('tab');
    const tabpanel = page.getByRole('tabpanel');
    await expect(tabs).toHaveCount(3);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'round-tab-0');
    await expect(
      page.getByText('第1試合 / 全3試合', { exact: true }),
    ).toBeVisible();

    const roundSignatures: string[] = [];
    const readCurrentMatchSignature = async (): Promise<string> => {
      const courtCard = page.locator('[data-court="C1"]');
      const pillButtons = courtCard.locator('button[data-highlighted]');
      await expect(pillButtons).toHaveCount(4);

      const names: string[] = [];
      for (let i = 0; i < 4; i += 1) {
        const nameText = await pillButtons
          .nth(i)
          .locator('span.truncate')
          .textContent();
        names.push((nameText ?? '').trim());
      }

      return normalizeMatchSignature(names);
    };

    roundSignatures.push(await readCurrentMatchSignature());

    const nextButton = page.getByRole('button', { name: '次の試合' });
    await expect(nextButton).toBeEnabled();
    await nextButton.click();

    await expect(
      page.getByText('第2試合 / 全3試合', { exact: true }),
    ).toBeVisible();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'round-tab-1');
    roundSignatures.push(await readCurrentMatchSignature());

    await expect(nextButton).toBeEnabled();
    await nextButton.click();

    await expect(
      page.getByText('第3試合 / 全3試合', { exact: true }),
    ).toBeVisible();
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'round-tab-2');
    await expect(
      page.getByText('最終試合に到達しました', { exact: true }),
    ).toBeVisible();
    await expect(nextButton).toBeDisabled();
    roundSignatures.push(await readCurrentMatchSignature());

    // All 3 rounds must represent distinct doubles partner combinations
    expect(new Set(roundSignatures).size).toBe(3);

    await tabs.nth(2).focus();
    await page.keyboard.press('Home');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'round-tab-0');

    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'round-tab-1');

    await page.keyboard.press('End');
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(tabpanel).toHaveAttribute('aria-labelledby', 'round-tab-2');
  });

  test('4. Reload & Tab-Switch Persistence via localStorage', async ({
    page,
  }) => {
    await page.goto('/settings');

    await page.getByRole('button', { name: '参加人数を増やす' }).click();
    await page.getByRole('button', { name: '参加人数を増やす' }).click();
    await expect(page.getByText('10名', { exact: true })).toBeVisible();

    await page.locator('[data-court-id="C2"]').click();
    await page.locator('[data-court-id="C3"]').click();
    await expect(
      page.getByText('2面稼働（2面選択）', { exact: true }),
    ).toBeVisible();

    const nav = page.getByRole('navigation');

    await nav.getByRole('link', { name: '名簿' }).click();
    await expect(page).toHaveURL(/\/players$/);
    await expect(
      page.getByText('参加中 10 / 全10名', { exact: true }),
    ).toBeVisible();

    await nav.getByRole('link', { name: '設定' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByText('10名', { exact: true })).toBeVisible();
    await expect(page.locator('[data-court-id="C1"]')).toHaveAttribute(
      'data-court-state',
      'active',
    );
    await expect(page.locator('[data-court-id="C2"]')).toHaveAttribute(
      'data-court-state',
      'unselected',
    );
    await expect(page.locator('[data-court-id="C3"]')).toHaveAttribute(
      'data-court-state',
      'active',
    );

    await nav.getByRole('link', { name: '対戦表' }).click();
    await expect(page).toHaveURL(/\/match$/);

    await page.getByRole('button', { name: '次の試合' }).click();
    await expect(
      page.getByText('第2試合 / 全10試合', { exact: true }),
    ).toBeVisible();

    await recordCourtScore(page, 'C1', 21, 17);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 17');

    await page.reload();

    await expect(page).toHaveURL(/\/match$/);
    await expect(page.getByTestId('header-active-summary')).toHaveText(
      '10名・2面',
    );
    await expect(
      page.getByText('第2試合 / 全10試合', { exact: true }),
    ).toBeVisible();
    await expect(page.locator('[data-court="C1"]')).toBeVisible();
    await expect(page.locator('[data-court="C3"]')).toBeVisible();
    await expect(page.locator('[data-court="C2"]')).toHaveCount(0);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 17');

    const storedRaw = await page.evaluate(() =>
      window.localStorage.getItem('rally-draw-session-v2'),
    );
    expect(storedRaw).not.toBeNull();

    await page
      .getByRole('navigation')
      .getByRole('link', { name: '名簿' })
      .click();
    await expect(page).toHaveURL(/\/players$/);
    await expect(
      page.getByText('参加中 10 / 全10名', { exact: true }),
    ).toBeVisible();
  });

  test('5. Mid-Session Roster Management (/players) preserves scored Round 1 and updates future rounds', async ({
    page,
  }) => {
    await page.goto('/match');

    const readRound1CourtNames = async (courtId: string): Promise<string[]> => {
      const pills = page
        .locator(`[data-court="${courtId}"]`)
        .locator('button[data-highlighted] span.truncate');
      const count = await pills.count();
      const names: string[] = [];

      for (let i = 0; i < count; i += 1) {
        names.push(((await pills.nth(i).textContent()) ?? '').trim());
      }

      return names;
    };

    const initialRound1C1 = await readRound1CourtNames('C1');
    const initialRound1C2 = await readRound1CourtNames('C2');

    // Scoring Round 1 locks it against subsequent roster edits
    await recordCourtScore(page, 'C1', 21, 16);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 16');

    await page
      .getByRole('navigation')
      .getByRole('link', { name: '名簿' })
      .click();
    await expect(page).toHaveURL(/\/players$/);

    const player1Input = page.getByLabel('プレイヤー1の名前', { exact: true });
    await player1Input.fill('田中 太郎');
    await player1Input.blur();
    await expect(player1Input).toHaveValue('田中 太郎');

    const p2BreakSwitch = page.getByRole('switch', {
      name: 'Player 2を休憩中にする',
    });
    await p2BreakSwitch.click();
    await expect(
      page.getByText('参加中 7 / 全8名', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('switch', { name: 'Player 2を参加中に戻す' }),
    ).toBeVisible();

    await page
      .getByLabel('新規プレイヤー名', { exact: true })
      .fill('鈴木 花子');
    await page.getByRole('button', { name: '追加', exact: true }).click();
    await expect(
      page.getByText('参加中 8 / 全9名', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel('プレイヤー9の名前', { exact: true }),
    ).toHaveValue('鈴木 花子');

    await page
      .getByRole('navigation')
      .getByRole('link', { name: '対戦表' })
      .click();
    await expect(page).toHaveURL(/\/match$/);
    await expect(
      page.getByText('第1試合 / 全10試合', { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 16');

    // Locked Round 1 keeps exact court assignments (reflecting only the Player 1 rename)
    const afterRound1C1 = await readRound1CourtNames('C1');
    const afterRound1C2 = await readRound1CourtNames('C2');
    const mapRenamed = (names: string[]): string[] =>
      names.map((n) => (n === 'Player 1' ? '田中 太郎' : n));

    expect(afterRound1C1).toEqual(mapRenamed(initialRound1C1));
    expect(afterRound1C2).toEqual(mapRenamed(initialRound1C2));

    // Unscored Round 2 regenerates with the updated active roster
    await page.getByRole('button', { name: '次の試合' }).click();
    await expect(
      page.getByText('第2試合 / 全10試合', { exact: true }),
    ).toBeVisible();
    await expect(
      page.locator('[data-court] button', { hasText: 'Player 2' }),
    ).toHaveCount(0);
    await expect(
      page.locator('[data-court] button', { hasText: '鈴木 花子' }),
    ).toHaveCount(1);

    const queueSection = page
      .getByRole('heading', { name: '待機・休憩中' })
      .locator('xpath=ancestor::section[1]');
    await expect(
      queueSection.getByText('Player 2', { exact: true }),
    ).toBeVisible();
    await expect(
      queueSection.getByText('休憩中', { exact: true }),
    ).toBeVisible();
  });

  test('6. Score Entry (21 - 18) & History/Leaderboard (/history)', async ({
    page,
  }) => {
    await page.goto('/settings');

    await page.getByRole('button', { name: '4', exact: true }).click();
    await page.locator('[data-court-id="C2"]').click();
    await setTargetRounds(page, 3);
    await page.getByRole('button', { name: '試合開始' }).click();
    await expect(page).toHaveURL(/\/match$/);

    const c1Card = page.locator('[data-court="C1"]');
    const playerPills = c1Card.locator('button[data-highlighted]');
    await expect(playerPills).toHaveCount(4);

    const teamANames: string[] = [];
    const teamBNames: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      teamANames.push(
        (
          (await playerPills.nth(i).locator('span.truncate').textContent()) ??
          ''
        ).trim(),
      );
    }
    for (let i = 2; i < 4; i += 1) {
      teamBNames.push(
        (
          (await playerPills.nth(i).locator('span.truncate').textContent()) ??
          ''
        ).trim(),
      );
    }

    await recordCourtScore(page, 'C1', 21, 18);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 18');

    await page
      .getByRole('navigation')
      .getByRole('link', { name: '成績・履歴' })
      .click();
    await expect(page).toHaveURL(/\/history$/);
    await assertNoHorizontalOverflow(page);

    const rows = page.locator('[data-testid^="standings-row-"]');
    await expect(rows).toHaveCount(4);

    for (const winner of teamANames) {
      const winnerRow = rows.filter({ hasText: winner });
      await expect(winnerRow).toContainText('1-0');
      await expect(winnerRow).toContainText('100%');
      await expect(winnerRow).toContainText('+3');
    }

    for (const loser of teamBNames) {
      const loserRow = rows.filter({ hasText: loser });
      await expect(loserRow).toContainText('0-1');
      await expect(loserRow).toContainText('0%');
      await expect(loserRow).toContainText('-3');
    }

    const completedCard = page.getByTestId('completed-match-0-r0-C1');
    await expect(completedCard).toBeVisible();
    await expect(completedCard).toContainText('C1');
    await expect(completedCard).toContainText('第1試合');
    await expect(completedCard).toContainText('21');
    await expect(completedCard).toContainText('18');

    await expect(
      page.getByRole('heading', { name: '公平性チェック' }),
    ).toBeVisible();
    await expect(page.getByTestId('fairness-health-pill')).toHaveText(
      '均等良好',
    );
    await expect(
      page.locator('[data-testid^="fairness-player-bar-"]'),
    ).toHaveCount(4);
  });

  test('7. QR / URL Share & Import in fresh browser context', async ({
    page,
    browser,
  }) => {
    await page.goto('/players');
    const p1Input = page.getByLabel('プレイヤー1の名前', { exact: true });
    await p1Input.fill('共有 選手');
    await p1Input.blur();

    await page
      .getByRole('navigation')
      .getByRole('link', { name: '対戦表' })
      .click();
    await expect(page).toHaveURL(/\/match$/);

    await recordCourtScore(page, 'C1', 21, 19);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 19');

    await page.getByRole('button', { name: 'セッションを共有' }).click();
    const shareDialog = page.getByRole('dialog');
    await expect(shareDialog).toBeVisible();

    const shareDialogBox = await shareDialog.boundingBox();
    expect(shareDialogBox).not.toBeNull();
    if (shareDialogBox) {
      expect(shareDialogBox.width).toBeGreaterThanOrEqual(280);
    }

    const qrSvg = shareDialog
      .locator('svg')
      .filter({ has: page.locator('title', { hasText: 'セッションを共有' }) });
    await expect(qrSvg).toBeVisible();
    const qrBox = await qrSvg.boundingBox();
    expect(qrBox).not.toBeNull();
    if (qrBox) {
      expect(qrBox.width).toBeGreaterThanOrEqual(150);
      expect(qrBox.height).toBeGreaterThanOrEqual(150);
    }

    const shareUrlInput = shareDialog.getByRole('textbox', {
      name: 'セッションを共有',
    });
    const shareUrl = await shareUrlInput.inputValue();
    expect(shareUrl).toMatch(/\/match\?share=[A-Za-z0-9_-]+/);

    const viewport = page.viewportSize() ?? { width: 390, height: 844 };
    const freshContext = await browser.newContext({ viewport });

    try {
      const freshPage = await freshContext.newPage();
      await freshPage.goto(shareUrl);

      await expect(freshPage).toHaveURL(/\/match$/);
      expect(freshPage.url()).not.toContain('share=');
      await expect(freshPage.getByRole('status').first()).toContainText(
        '共有セッションを読み込みました',
      );
      await expect(freshPage.getByTestId('court-score-C1')).toHaveText(
        '21 - 19',
      );
      await expect(
        freshPage.locator('[data-court] button', { hasText: '共有 選手' }),
      ).toHaveCount(1);
    } finally {
      await freshContext.close();
    }
  });

  test('8. Dark Mode, JP/EN Toggle & * Fallback Redirect', async ({ page }) => {
    await page.goto('/settings');

    const html = page.locator('html');
    await expect(html).not.toHaveClass(/\bdark\b/);
    await expect(html).toHaveAttribute('lang', 'ja');

    const themeToggle = page.getByRole('button', {
      name: '体育館ダークモード切替',
    });
    await themeToggle.click();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(themeToggle).toHaveAttribute('aria-pressed', 'true');

    await themeToggle.click();
    await expect(html).not.toHaveClass(/\bdark\b/);
    await expect(themeToggle).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('button', { name: '言語切替 (JP / EN)' }).click();
    await expect(html).toHaveAttribute('lang', 'en');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Session Setup' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Start Matches' }),
    ).toBeVisible();

    const nav = page.getByRole('navigation');
    await nav.getByRole('link', { name: 'Players' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Players' }),
    ).toBeVisible();

    await nav.getByRole('link', { name: 'History' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'History' }),
    ).toBeVisible();

    await nav.getByRole('link', { name: 'Matches' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Matches' }),
    ).toBeVisible();

    await page
      .getByRole('button', { name: 'Switch language (JP / EN)' })
      .click();
    await expect(html).toHaveAttribute('lang', 'ja');
    await expect(
      page.getByRole('heading', { level: 1, name: '対戦表' }),
    ).toBeVisible();

    await page.goto('/does-not-exist');
    await expect(page).toHaveURL(/\/settings$/);
    await expect(
      page.getByRole('heading', { level: 1, name: '試合設定' }),
    ).toBeVisible();
  });

  test('9. 24-Player Share QR Rendering & Reshuffled Schedule Preservation', async ({
    page,
    browser,
  }) => {
    await page.goto('/settings');
    await page.getByRole('button', { name: '16', exact: true }).click();
    await expect(page.getByText('16名', { exact: true })).toBeVisible();

    const increasePlayersBtn = page.getByRole('button', {
      name: '参加人数を増やす',
    });
    for (let i = 0; i < 8; i += 1) {
      await increasePlayersBtn.click();
    }
    await expect(page.getByText('24名', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: '全選択', exact: true }).click();
    await expect(
      page.getByText('6面稼働（6面選択）', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: '試合開始' }).click();
    await expect(page).toHaveURL(/\/match$/);

    await page.getByRole('button', { name: 'セッションを共有' }).click();
    const shareDialog24 = page.getByRole('dialog');
    await expect(shareDialog24).toBeVisible();

    const qrSvg24 = shareDialog24
      .locator('svg')
      .filter({ has: page.locator('title', { hasText: 'セッションを共有' }) });
    await expect(qrSvg24).toBeVisible();
    const qrBox24 = await qrSvg24.boundingBox();
    expect(qrBox24).not.toBeNull();
    if (qrBox24) {
      expect(qrBox24.width).toBeGreaterThanOrEqual(150);
      expect(qrBox24.height).toBeGreaterThanOrEqual(150);
    }

    const shareUrl24 = await shareDialog24
      .getByRole('textbox', { name: 'セッションを共有' })
      .inputValue();
    expect(shareUrl24).toMatch(/\/match\?share=[A-Za-z0-9_-]+/);

    await shareDialog24.getByRole('button', { name: '閉じる' }).first().click();
    await expect(shareDialog24).toHaveCount(0);

    // Locked Round 1 stays intact while unlocked Round 2 reshuffles and survives share import
    await clearAppStorage(page);
    await page.goto('/match');

    await page.getByRole('tab', { name: '第2試合' }).click();
    await expect(
      page.getByText('第2試合 / 全10試合', { exact: true }),
    ).toBeVisible();
    const initialRound2C1 = await readCourtNames(page, 'C1');

    await page.getByRole('tab', { name: '第1試合' }).click();
    await expect(
      page.getByText('第1試合 / 全10試合', { exact: true }),
    ).toBeVisible();

    await recordCourtScore(page, 'C1', 21, 15);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 15');
    const lockedRound1C1 = await readCourtNames(page, 'C1');

    // Retry reshuffle until Round 2 diverges from the initial seed=1 pairing
    let reshuffledRound2C1: string[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await page.getByRole('button', { name: '再抽選' }).click();
      await page.getByRole('tab', { name: '第2試合' }).click();
      await expect(
        page.getByText('第2試合 / 全10試合', { exact: true }),
      ).toBeVisible();
      reshuffledRound2C1 = await readCourtNames(page, 'C1');

      await page.getByRole('tab', { name: '第1試合' }).click();
      await expect(
        page.getByText('第1試合 / 全10試合', { exact: true }),
      ).toBeVisible();

      if (
        normalizeMatchSignature(reshuffledRound2C1) !==
        normalizeMatchSignature(initialRound2C1)
      ) {
        break;
      }
    }

    expect(normalizeMatchSignature(reshuffledRound2C1)).not.toBe(
      normalizeMatchSignature(initialRound2C1),
    );
    expect(await readCourtNames(page, 'C1')).toEqual(lockedRound1C1);

    await page.getByRole('button', { name: 'セッションを共有' }).click();
    const shareDialog = page.getByRole('dialog');
    await expect(shareDialog).toBeVisible();

    const shareUrl = await shareDialog
      .getByRole('textbox', { name: 'セッションを共有' })
      .inputValue();
    expect(shareUrl).toMatch(/\/match\?share=[A-Za-z0-9_-]+/);

    const viewport = page.viewportSize() ?? { width: 390, height: 844 };
    const freshContext = await browser.newContext({ viewport });

    try {
      const freshPage = await freshContext.newPage();
      await freshPage.goto(shareUrl);

      await expect(freshPage).toHaveURL(/\/match$/);
      expect(freshPage.url()).not.toContain('share=');
      await expect(
        freshPage
          .getByRole('status')
          .filter({ hasText: '共有セッションを読み込みました' }),
      ).toBeVisible();
      await expect(freshPage.getByTestId('court-score-C1')).toHaveText(
        '21 - 15',
      );
      expect(await readCourtNames(freshPage, 'C1')).toEqual(lockedRound1C1);

      await freshPage.getByRole('button', { name: '次の試合' }).click();
      await expect(
        freshPage.getByText('第2試合 / 全10試合', { exact: true }),
      ).toBeVisible();
      expect(await readCourtNames(freshPage, 'C1')).toEqual(reshuffledRound2C1);
    } finally {
      await freshContext.close();
    }
  });

  test('10. Share Import Confirmation Dialog & Undo on Active Session', async ({
    page,
    browser,
  }) => {
    const viewport = page.viewportSize() ?? { width: 390, height: 844 };
    const singlesContext = await browser.newContext({ viewport });
    let singlesShareUrl = '';

    try {
      const singlesPage = await singlesContext.newPage();
      await singlesPage.goto('/settings');
      await singlesPage.getByRole('button', { name: 'シングルス' }).click();
      await singlesPage.getByRole('button', { name: '4', exact: true }).click();
      await singlesPage.getByRole('button', { name: '試合開始' }).click();
      await expect(singlesPage).toHaveURL(/\/match$/);

      await singlesPage
        .getByRole('navigation')
        .getByRole('link', { name: '名簿' })
        .click();
      const p1Input = singlesPage.getByLabel('プレイヤー1の名前', {
        exact: true,
      });
      await p1Input.fill('シングル 太郎');
      await p1Input.blur();

      await singlesPage
        .getByRole('navigation')
        .getByRole('link', { name: '対戦表' })
        .click();
      await expect(singlesPage).toHaveURL(/\/match$/);
      await recordCourtScore(singlesPage, 'C1', 15, 11);
      await expect(singlesPage.getByTestId('court-score-C1')).toHaveText(
        '15 - 11',
      );

      await singlesPage
        .getByRole('button', { name: 'セッションを共有' })
        .click();
      const shareDialog = singlesPage.getByRole('dialog');
      await expect(shareDialog).toBeVisible();
      singlesShareUrl = await shareDialog
        .getByRole('textbox', { name: 'セッションを共有' })
        .inputValue();
      expect(singlesShareUrl).toMatch(/\/match\?share=[A-Za-z0-9_-]+/);
    } finally {
      await singlesContext.close();
    }

    await page.goto('/match');
    await recordCourtScore(page, 'C1', 21, 15);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 15');

    await page.goto(singlesShareUrl);
    await expect(page).toHaveURL(/\/match$/);
    expect(page.url()).not.toContain('share=');

    const cancelDialog = page.getByRole('dialog');
    await expect(cancelDialog).toBeVisible();
    await expect(cancelDialog).toContainText(
      '共有セッションを読み込みますか？',
    );

    await cancelDialog.getByRole('button', { name: '今のまま続ける' }).click();
    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 15');
    await expect(
      page.locator('[data-court="C1"]').getByText('ダブルス', { exact: true }),
    ).toBeVisible();

    await page.goto(singlesShareUrl);
    await expect(page).toHaveURL(/\/match$/);
    expect(page.url()).not.toContain('share=');

    const confirmDialog = page.getByRole('dialog');
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog).toContainText(
      '共有セッションを読み込みますか？',
    );
    await confirmDialog.getByRole('button', { name: '読み込む' }).click();
    await expect(confirmDialog).toHaveCount(0);

    const importedBanner = page
      .getByRole('status')
      .filter({ hasText: '共有セッションを読み込みました' });
    await expect(importedBanner).toBeVisible();
    await expect(page.getByTestId('court-score-C1')).toHaveText('15 - 11');
    await expect(
      page
        .locator('[data-court="C1"]')
        .getByText('シングルス', { exact: true }),
    ).toBeVisible();
    await expect(
      page.locator('[data-court] button', { hasText: 'シングル 太郎' }),
    ).toHaveCount(1);

    await importedBanner.getByRole('button', { name: '元に戻す' }).click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '直前のセッションに戻しました' }),
    ).toBeVisible();
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 15');
    await expect(
      page.locator('[data-court="C1"]').getByText('ダブルス', { exact: true }),
    ).toBeVisible();
  });

  test('11. Share Import preserves historical court when active courts are reduced', async ({
    page,
    browser,
  }) => {
    await page.goto('/settings');

    await expect(page.locator('[data-court-id="C1"]')).toHaveAttribute(
      'data-court-state',
      'active',
    );
    await expect(page.locator('[data-court-id="C2"]')).toHaveAttribute(
      'data-court-state',
      'active',
    );

    await page.getByRole('button', { name: '試合開始' }).click();
    await expect(page).toHaveURL(/\/match$/);
    await expect(
      page.getByText('第1試合 / 全10試合', { exact: true }),
    ).toBeVisible();
    await expect(page.locator('[data-court="C1"]')).toBeVisible();
    await expect(page.locator('[data-court="C2"]')).toBeVisible();

    const round1C1Names = await readCourtNames(page, 'C1');
    const round1C2Names = await readCourtNames(page, 'C2');

    // Scoring Round 1 locks its historical C1 + C2 matches before C1 is deselected
    await recordCourtScore(page, 'C1', 21, 16);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 16');

    await page
      .getByRole('navigation')
      .getByRole('link', { name: '設定' })
      .click();
    await expect(page).toHaveURL(/\/settings$/);

    const c1Btn = page.locator('[data-court-id="C1"]');
    await c1Btn.click();
    await expect(c1Btn).toHaveAttribute('data-court-state', 'unselected');
    await expect(page.locator('[data-court-id="C2"]')).toHaveAttribute(
      'data-court-state',
      'active',
    );
    await expect(
      page.getByText('1面稼働（1面選択）', { exact: true }),
    ).toBeVisible();

    // Locked Round 1 retains historical C1 + C2 while unlocked Round 2 regenerates with C2 only
    await page.getByRole('button', { name: '試合開始' }).click();
    await expect(page).toHaveURL(/\/match$/);
    await expect(page.locator('[data-court="C1"]')).toBeVisible();
    await expect(page.locator('[data-court="C2"]')).toBeVisible();
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 16');

    await page.getByRole('button', { name: '次の試合' }).click();
    await expect(
      page.getByText('第2試合 / 全10試合', { exact: true }),
    ).toBeVisible();
    await expect(page.locator('[data-court="C2"]')).toBeVisible();
    await expect(page.locator('[data-court="C1"]')).toHaveCount(0);

    await page.getByRole('tab', { name: '第1試合' }).click();
    await expect(
      page.getByText('第1試合 / 全10試合', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'セッションを共有' }).click();
    const shareDialog = page.getByRole('dialog');
    await expect(shareDialog).toBeVisible();

    const shareUrl = await shareDialog
      .getByRole('textbox', { name: 'セッションを共有' })
      .inputValue();
    expect(shareUrl).toMatch(/\/match\?share=[A-Za-z0-9_-]+/);

    const viewport = page.viewportSize() ?? { width: 390, height: 844 };
    const freshContext = await browser.newContext({ viewport });

    try {
      const freshPage = await freshContext.newPage();
      await freshPage.goto(shareUrl);

      await expect(freshPage).toHaveURL(/\/match$/);
      expect(freshPage.url()).not.toContain('share=');
      await expect(
        freshPage
          .getByRole('status')
          .filter({ hasText: '共有セッションを読み込みました' }),
      ).toBeVisible();

      await expect(freshPage.locator('[data-court="C1"]')).toBeVisible();
      await expect(freshPage.locator('[data-court="C2"]')).toBeVisible();
      await expect(freshPage.getByTestId('court-score-C1')).toHaveText(
        '21 - 16',
      );
      expect(await readCourtNames(freshPage, 'C1')).toEqual(round1C1Names);
      expect(await readCourtNames(freshPage, 'C2')).toEqual(round1C2Names);

      // Imported unlocked Round 2 retains the active C2-only config without regeneration
      await freshPage.getByRole('button', { name: '次の試合' }).click();
      await expect(
        freshPage.getByText('第2試合 / 全10試合', { exact: true }),
      ).toBeVisible();
      await expect(freshPage.locator('[data-court="C2"]')).toBeVisible();
      await expect(freshPage.locator('[data-court="C1"]')).toHaveCount(0);

      await freshPage
        .getByRole('navigation')
        .getByRole('link', { name: '成績・履歴' })
        .click();
      await expect(freshPage).toHaveURL(/\/history$/);
      const completedCard = freshPage.getByTestId('completed-match-0-r0-C1');
      await expect(completedCard).toBeVisible();
      await expect(completedCard).toContainText('C1');
      await expect(completedCard).toContainText('21');
      await expect(completedCard).toContainText('16');
    } finally {
      await freshContext.close();
    }
  });
});
