import AxeBuilder from '@axe-core/playwright';
import {
  type BrowserContext,
  type BrowserType,
  errors,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { loadVercelPreviewHeaders } from '../scripts/vercel-headers';
import type { CourtId } from '../src/domain/types';
import { formatCourtName } from '../src/state/labels';

const EXPECTED_SECURITY_HEADERS = loadVercelPreviewHeaders();

const POLICY_VIOLATION_PATTERN =
  /content security policy|content-security-policy|securitypolicyviolation|error with permissions-policy header/i;

const trackedPolicyViolations = new WeakMap<Page, string[]>();

async function monitorPagePolicyViolations(targetPage: Page): Promise<void> {
  const violations: string[] = [];
  trackedPolicyViolations.set(targetPage, violations);

  targetPage.on('console', (message) => {
    const text = message.text();

    if (POLICY_VIOLATION_PATTERN.test(text)) {
      violations.push(`[console:${message.type()}] ${text}`);
    }
  });

  targetPage.on('pageerror', (error) => {
    if (
      error.name === 'SecurityError' ||
      POLICY_VIOLATION_PATTERN.test(error.message)
    ) {
      violations.push(`[pageerror:${error.name}] ${error.message}`);
    }
  });

  await targetPage.addInitScript(() => {
    window.addEventListener('securitypolicyviolation', (event) => {
      console.error(
        `[securitypolicyviolation] ${event.effectiveDirective} blocked ${event.blockedURI || 'inline'}`,
      );
    });
  });
}

function assertNoPolicyViolations(targetPage: Page): void {
  expect(trackedPolicyViolations.get(targetPage) ?? []).toEqual([]);
}

function assertSecurityHeaders(actualHeaders: Record<string, string>): void {
  for (const [key, expectedValue] of Object.entries(
    EXPECTED_SECURITY_HEADERS,
  )) {
    expect(actualHeaders[key.toLowerCase()]).toBe(expectedValue);
  }
}

async function clearAppStorage(page: Page): Promise<void> {
  await page.goto('/');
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

async function assertNoSeriousOrCriticalA11yViolations(
  page: Page,
  scopeLabel: string,
): Promise<void> {
  // Let finite CSS transitions (e.g. 150ms tab color transitions) settle so
  // axe-core evaluates steady-state contrast rather than interpolated frames.
  await page.evaluate(async () => {
    const finiteAnimations = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === 'running' &&
          animation.effect?.getComputedTiming().iterations !== Infinity,
      );

    await Promise.allSettled(
      finiteAnimations.map((animation) => animation.finished),
    );
  });

  const results = await new AxeBuilder({ page }).analyze();
  const blockingViolations = results.violations.filter(
    (violation) =>
      violation.impact === 'serious' || violation.impact === 'critical',
  );

  expect(
    blockingViolations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.map((node) => ({
        target: node.target,
        failureSummary: node.failureSummary,
      })),
    })),
    `Expected zero serious/critical axe-core violations on ${scopeLabel}`,
  ).toEqual([]);
}

async function assertTapTargetAndHitTestable(locator: Locator): Promise<void> {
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
    const match = /^(\d+)試合$/.exec(text.trim());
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
  courtId: CourtId,
  teamAScore: number,
  teamBScore: number,
): Promise<void> {
  const courtName = formatCourtName(courtId);
  const trigger = page.getByRole('button', {
    name: new RegExp(
      `^(?:${courtName} スコア入力|\\d+ - \\d+（${courtName} スコア編集）)$`,
    ),
  });

  await trigger.click();

  const dialog = page.getByRole('dialog');

  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('spinbutton', { name: '上段' })
    .fill(String(teamAScore));
  await dialog
    .getByRole('spinbutton', { name: '下段' })
    .fill(String(teamBScore));
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toHaveCount(0);
}

function normalizeMatchSignature(playerLabels: readonly string[]): string {
  const teamA = playerLabels.slice(0, 2).sort().join('&');
  const teamB = playerLabels.slice(2, 4).sort().join('&');

  return [teamA, teamB].sort().join(' vs ');
}

async function readCourtPlayerLabels(
  page: Page,
  courtId: CourtId,
): Promise<string[]> {
  const pills = page
    .locator(`[data-court="${courtId}"]`)
    .locator('button[data-highlighted] span.truncate');

  await expect(pills.first()).toBeVisible();

  const count = await pills.count();
  const labels: string[] = [];

  for (let i = 0; i < count; i += 1) {
    labels.push(((await pills.nth(i).textContent()) ?? '').trim());
  }

  return labels;
}

async function withIsolatedBrowserContext<T>(
  browserType: BrowserType,
  options: {
    readonly baseURL: string | undefined;
    readonly viewport: { readonly width: number; readonly height: number };
  },
  run: (context: BrowserContext, page: Page) => Promise<T>,
): Promise<T> {
  // Launch a dedicated browser process so WebKit's shared SWServer queue is
  // not stalled by ephemeral contexts torn down mid-install in earlier tests.
  const isolatedBrowser = await browserType.launch();

  try {
    const isolatedContext = await isolatedBrowser.newContext({
      baseURL: options.baseURL,
      viewport: options.viewport,
    });

    try {
      const isolatedPage = await isolatedContext.newPage();
      await monitorPagePolicyViolations(isolatedPage);

      return await run(isolatedContext, isolatedPage);
    } finally {
      await isolatedContext.close();
    }
  } finally {
    await isolatedBrowser.close();
  }
}

async function waitForControllingServiceWorker(page: Page): Promise<void> {
  const readyScriptUrl = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) {
      return null;
    }

    const registration = await navigator.serviceWorker.ready;

    return registration.active?.scriptURL ?? null;
  });

  expect(readyScriptUrl).toMatch(/\/sw\.js$/);

  const readControllerScriptUrl = () =>
    page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? null);

  let controllerScriptUrl = await readControllerScriptUrl();

  if (controllerScriptUrl === null) {
    try {
      await page.waitForFunction(
        () =>
          navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js') ??
          false,
        undefined,
        { timeout: 3_000 },
      );
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) {
        throw error;
      }

      await page.reload();
    }

    controllerScriptUrl = await readControllerScriptUrl();
  }

  expect(controllerScriptUrl).toMatch(/\/sw\.js$/);
}

test.describe('Rally Draw Mobile E2E (Clean Court Light 2-Screen + Bottom Sheets)', () => {
  test.beforeEach(async ({ page }) => {
    await monitorPagePolicyViolations(page);
    await clearAppStorage(page);
  });

  test.afterEach(({ page }) => {
    assertNoPolicyViolations(page);
  });

  test('1. 375x667 zero horizontal overflow, >=44x44px hit targets, and focused 2-screen chrome', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');

    const html = page.locator('html');

    await expect(html).toHaveAttribute('lang', 'ja');
    await expect(html).not.toHaveClass(/\bdark\b/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Rally Draw' }),
    ).toBeVisible();

    // Verify 2-screen layout omits bottom tab navigation, theme/language switches, and range sliders
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /ダークモード/ }),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: /言語切替/ })).toHaveCount(0);
    await expect(page.getByRole('slider')).toHaveCount(0);

    await assertNoHorizontalOverflow(page);

    const doublesBtn = page.getByRole('button', {
      name: 'ダブルス',
      exact: true,
    });
    const singlesBtn = page.getByRole('button', {
      name: 'シングルス',
      exact: true,
    });
    const incPlayersBtn = page.getByRole('button', {
      name: '参加人数を増やす',
    });
    const courtGroup = page.getByRole('group', { name: 'コート数選択' });
    const court1Btn = courtGroup.getByRole('button', {
      name: '1面',
      exact: true,
    });
    const court6Btn = courtGroup.getByRole('button', {
      name: '6面',
      exact: true,
    });
    const optionsToggle = page.getByRole('button', { name: /詳細オプション/ });
    const createCta = page.getByRole('button', { name: '対戦表を作成 →' });

    await assertTapTargetAndHitTestable(doublesBtn);
    await assertTapTargetAndHitTestable(singlesBtn);
    await assertTapTargetAndHitTestable(incPlayersBtn);
    await assertTapTargetAndHitTestable(court1Btn);
    await assertTapTargetAndHitTestable(court6Btn);
    await assertTapTargetAndHitTestable(optionsToggle);
    await assertTapTargetAndHitTestable(createCta);

    await createCta.click();
    await expect(page).toHaveURL(/\/match$/);
    await assertNoHorizontalOverflow(page);
    await expect(page.getByRole('navigation')).toHaveCount(0);

    await assertTapTargetAndHitTestable(
      page.getByRole('link', { name: '← 条件設定' }),
    );
    await assertTapTargetAndHitTestable(
      page.getByRole('button', { name: 'メンバー', exact: true }),
    );
    await assertTapTargetAndHitTestable(
      page.getByRole('button', { name: 'メニュー', exact: true }),
    );
    await assertTapTargetAndHitTestable(
      page.getByRole('button', { name: '次の試合' }),
    );
    await assertTapTargetAndHitTestable(
      page.getByRole('button', { name: '第1コート スコア入力' }),
    );

    // Narrow 320px viewport check for header, 64-char unbroken waiting/paused/court chips, sheets, and setup rows
    await page.setViewportSize({ width: 320, height: 667 });
    await assertNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'メンバー', exact: true }).click();
    const rosterDialog = page.getByRole('dialog');
    await expect(rosterDialog).toBeVisible();

    const lateNameInput = rosterDialog.getByRole('textbox', {
      name: '途中参加の名前',
    });
    const addMemberBtn = rosterDialog.getByRole('button', {
      name: '+ 追加',
      exact: true,
    });

    await lateNameInput.fill('A'.repeat(64));
    await addMemberBtn.click();
    await lateNameInput.fill('B'.repeat(64));
    await addMemberBtn.click();

    for (let num = 1; num <= 8; num += 1) {
      const input = rosterDialog.getByRole('textbox', {
        name: `#${num} の名前`,
      });
      await input.fill(`${String.fromCharCode(66 + num)}`.repeat(64));
    }
    await rosterDialog
      .getByRole('textbox', { name: '#8 の名前' })
      .press('Enter');

    await rosterDialog
      .getByRole('button', { name: `参加中：${'B'.repeat(64)}を休憩中にする` })
      .click();
    await assertNoHorizontalOverflow(page);
    const rosterScrollOverflow = await rosterDialog.evaluate((dialog) => {
      const scroller = dialog.querySelector<HTMLElement>('.overflow-y-auto');

      return scroller ? scroller.scrollWidth > scroller.clientWidth : false;
    });
    expect(rosterScrollOverflow).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    await page
      .locator('[data-court="C1"] button[data-highlighted]')
      .first()
      .click();
    const clearHighlightChip = page.getByRole('button', {
      name: /のハイライトを解除/,
    });

    await expect(clearHighlightChip).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole('button', { name: '第1コート スコア入力' }).click();
    const scoreModal = page.getByRole('dialog');

    await expect(scoreModal).toBeVisible();
    await assertNoHorizontalOverflow(page);
    const scoreModalDims = await scoreModal.evaluate((dialog) => ({
      scrollWidth: dialog.scrollWidth,
      clientWidth: dialog.clientWidth,
    }));

    expect(scoreModalDims.scrollWidth).toBeLessThanOrEqual(
      scoreModalDims.clientWidth,
    );
    await scoreModal.getByRole('button', { name: 'キャンセル' }).click();
    await expect(scoreModal).toHaveCount(0);

    await clearHighlightChip.click();
    await expect(clearHighlightChip).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: '公平性チェック' })
      .click();
    await expect(page.getByTestId('fairness-health-pill')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    const analyticsScrollOverflow = await page
      .getByRole('dialog')
      .evaluate((dialog) => {
        const scroller = dialog.querySelector<HTMLElement>('.overflow-y-auto');

        return scroller ? scroller.scrollWidth > scroller.clientWidth : false;
      });
    expect(analyticsScrollOverflow).toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goto('/');
    await assertNoHorizontalOverflow(page);
  });

  test('2. Setup Court Count (1面..6面), 詳細オプション (レベルバランス考慮), Waiting Queue for 9 Players, & Unknown Route Redirect', async ({
    page,
  }) => {
    await page.goto('/');

    await page.getByRole('button', { name: '参加人数を増やす' }).click();
    await expect(page.getByText('9名', { exact: true })).toBeVisible();
    await expect(page.getByText('9名なら最大2面で同時進行')).toBeVisible();

    const courtGroup = page.getByRole('group', { name: 'コート数選択' });

    await courtGroup.getByRole('button', { name: '3面', exact: true }).click();
    await expect(page.getByText('2面で編成されます')).toBeVisible();

    await courtGroup.getByRole('button', { name: '2面', exact: true }).click();
    await expect(
      courtGroup.getByRole('button', { name: '2面', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');

    const optionsToggle = page.getByRole('button', { name: /詳細オプション/ });

    await expect(optionsToggle).toHaveAttribute('aria-expanded', 'false');
    await optionsToggle.click();
    await expect(optionsToggle).toHaveAttribute('aria-expanded', 'true');

    const balanceSwitch = page.getByRole('switch', {
      name: 'レベルバランス考慮',
    });

    await expect(balanceSwitch).toHaveAttribute('aria-checked', 'false');
    await balanceSwitch.click();
    await expect(balanceSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(optionsToggle).toContainText('バランス考慮ON');

    await balanceSwitch.click();
    await expect(balanceSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(optionsToggle).toContainText(
      '未設定（名前・タイマー・バランス）',
    );

    await balanceSwitch.click();
    await expect(balanceSwitch).toHaveAttribute('aria-checked', 'true');

    await page
      .getByRole('button', { name: 'メンバー名・参加状態を編集' })
      .click();
    const setupRosterDialog = page.getByRole('dialog');

    await expect(setupRosterDialog).toBeVisible();
    const p1RankABtn = setupRosterDialog.getByRole('button', {
      name: 'メンバー 1のランク A',
      exact: true,
    });

    await p1RankABtn.click();
    await expect(p1RankABtn).toHaveAttribute('aria-pressed', 'true');
    await setupRosterDialog.getByRole('button', { name: '閉じる' }).click();
    await expect(setupRosterDialog).toHaveCount(0);

    await page.getByRole('button', { name: '対戦表を作成 →' }).click();
    await expect(page).toHaveURL(/\/match$/);

    await expect(page.getByTestId('header-active-summary')).toHaveText(
      '9名・2面',
    );
    await expect(page.locator('[data-court="C1"]')).toContainText('第1コート');
    await expect(page.locator('[data-court="C2"]')).toContainText('第2コート');
    await expect(page.locator('[data-court="C3"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^#1 A / })).toBeVisible();

    const queueSection = page
      .getByRole('heading', { name: '待機中・1名' })
      .locator('xpath=ancestor::section[1]');

    await expect(queueSection).toBeVisible();
    await expect(
      queueSection.getByRole('button', { name: '+ 途中参加・休憩調整' }),
    ).toBeVisible();

    // Unknown routes redirect cleanly to Setup (/)
    await page.goto('/does-not-exist');
    await expect(page).toHaveURL(/\/$/);
  });

  test('3. 4-Player Doubles 1-Court Rotation generates 3 distinct rounds & supports round picker + extend', async ({
    page,
  }) => {
    await page.goto('/');

    await page
      .getByRole('group', { name: '参加人数クイック選択' })
      .getByRole('button', { name: '4', exact: true })
      .click();
    await expect(page.getByText('4名', { exact: true })).toBeVisible();

    await page
      .getByRole('group', { name: 'コート数選択' })
      .getByRole('button', { name: '1面', exact: true })
      .click();

    await setTargetRounds(page, 3);
    await page.getByRole('button', { name: '対戦表を作成 →' }).click();
    await expect(page).toHaveURL(/\/match$/);

    const roundHeading = page.getByRole('heading', { level: 1 });

    await expect(roundHeading).toContainText('第 1 試合');
    await expect(roundHeading).toContainText('/ 全3試合');

    const roundSignatures: string[] = [];
    roundSignatures.push(
      normalizeMatchSignature(await readCourtPlayerLabels(page, 'C1')),
    );

    await page.getByRole('button', { name: '次の試合' }).click();
    await expect(roundHeading).toContainText('第 2 試合');
    roundSignatures.push(
      normalizeMatchSignature(await readCourtPlayerLabels(page, 'C1')),
    );

    await page.getByRole('button', { name: '次の試合' }).click();
    await expect(roundHeading).toContainText('第 3 試合');
    await expect(page.getByText('最終試合', { exact: true })).toBeVisible();
    roundSignatures.push(
      normalizeMatchSignature(await readCourtPlayerLabels(page, 'C1')),
    );

    expect(new Set(roundSignatures).size).toBe(3);

    const extendBtn = page.getByRole('button', { name: '+5試合追加' });

    await expect(extendBtn).toBeVisible();
    await extendBtn.click();
    await expect(roundHeading).toContainText('第 3 試合');
    await expect(roundHeading).toContainText('/ 全8試合');
    await expect(page.getByText('最終試合', { exact: true })).toHaveCount(0);

    // Open round picker by tapping the round heading button
    await roundHeading.getByRole('button').click();
    const picker = page.getByRole('group', { name: '試合番号一覧' });

    await expect(picker).toBeVisible();
    await expect(
      picker.getByRole('button', { name: '第8試合', exact: true }),
    ).toBeVisible();
    await picker.getByRole('button', { name: '第1試合', exact: true }).click();
    await expect(roundHeading).toContainText('第 1 試合');
    await expect(roundHeading).toContainText('/ 全8試合');
  });

  test('4. Mid-Session RosterSheet (rename, break toggle, late-join) preserves scored Round 1 & persists across reload', async ({
    page,
  }) => {
    await page.goto('/match');

    const initialRound1C1 = await readCourtPlayerLabels(page, 'C1');
    const initialRound1C2 = await readCourtPlayerLabels(page, 'C2');

    await recordCourtScore(page, 'C1', 21, 16);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 16');

    await page.getByRole('button', { name: 'メンバー', exact: true }).click();
    const rosterDialog = page.getByRole('dialog');

    await expect(
      rosterDialog.getByRole('heading', { name: 'メンバー調整' }),
    ).toBeVisible();
    await expect(rosterDialog.getByText('参加中 8名 / 全8名')).toBeVisible();

    const p1Input = rosterDialog.getByLabel('#1 の名前', { exact: true });

    await p1Input.fill('田中 太郎');
    await p1Input.blur();
    await expect(p1Input).toHaveValue('田中 太郎');

    await rosterDialog
      .getByRole('button', { name: '参加中：メンバー 2を休憩中にする' })
      .click();
    await expect(rosterDialog.getByText('参加中 7名 / 全8名')).toBeVisible();

    await rosterDialog
      .getByLabel('途中参加の名前', { exact: true })
      .fill('鈴木 花子');
    await rosterDialog.getByRole('button', { name: '+ 追加' }).click();
    await expect(rosterDialog.getByText('参加中 8名 / 全9名')).toBeVisible();
    await expect(
      rosterDialog.getByLabel('#9 の名前', { exact: true }),
    ).toHaveValue('鈴木 花子');

    await rosterDialog.getByRole('button', { name: '閉じる' }).click();
    await expect(rosterDialog).toHaveCount(0);

    // Locked Round 1 retains exact assignments (with #1 renamed)
    const mapRenamed = (labels: string[]): string[] =>
      labels.map((label) => (label === '#1' ? '#1 田中 太郎' : label));

    expect(await readCourtPlayerLabels(page, 'C1')).toEqual(
      mapRenamed(initialRound1C1),
    );
    expect(await readCourtPlayerLabels(page, 'C2')).toEqual(
      mapRenamed(initialRound1C2),
    );

    // Unscored Round 2 excludes paused #2 and includes late-joiner #9
    await page.getByRole('button', { name: '次の試合' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      '第 2 試合',
    );
    await expect(
      page.locator('[data-court] button span.truncate', { hasText: /^#2$/ }),
    ).toHaveCount(0);
    await expect(
      page.locator('[data-court] button', { hasText: '#9 鈴木 花子' }),
    ).toHaveCount(1);

    // Reload preserves state via localStorage
    await page.reload();
    await expect(page).toHaveURL(/\/match$/);
    await expect(page.getByTestId('header-active-summary')).toHaveText(
      '8名・2面',
    );
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      '第 2 試合',
    );

    await page.getByRole('link', { name: '← 条件設定' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('link', { name: '対戦表へ戻る →' }),
    ).toBeVisible();
  });

  test('5. Score Entry & AnalyticsSheet (公平性チェック & 戦績・履歴) via ⋯ Menu', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');

    await page
      .getByRole('group', { name: '参加人数クイック選択' })
      .getByRole('button', { name: '4', exact: true })
      .click();
    await page
      .getByRole('group', { name: 'コート数選択' })
      .getByRole('button', { name: '1面', exact: true })
      .click();
    await setTargetRounds(page, 3);
    await page.getByRole('button', { name: '対戦表を作成 →' }).click();
    await expect(page).toHaveURL(/\/match$/);

    const courtLabels = await readCourtPlayerLabels(page, 'C1');
    const toDisplayName = (label: string): string => {
      const match = /^#(\d+)(?:\s+(.+))?$/.exec(label);

      if (!match) {
        return label;
      }

      return match[2] ?? `メンバー ${match[1]}`;
    };
    const teamANames = courtLabels.slice(0, 2).map(toDisplayName);
    const teamBNames = courtLabels.slice(2, 4).map(toDisplayName);

    await recordCourtScore(page, 'C1', 21, 18);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 18');

    // Open ⋯ Menu -> 公平性チェック
    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    const menuSheet = page.getByRole('dialog');

    await menuSheet.getByRole('button', { name: '公平性チェック' }).click();

    const analyticsSheet = page.getByRole('dialog');

    await expect(analyticsSheet.getByTestId('fairness-health-pill')).toHaveText(
      'バランス良好',
    );
    await expect(
      analyticsSheet.locator('[data-testid^="fairness-player-bar-"]'),
    ).toHaveCount(4);
    await assertNoHorizontalOverflow(page);

    // Switch to 戦績・履歴 tab inside AnalyticsSheet
    await analyticsSheet.getByRole('tab', { name: '戦績・履歴' }).click();
    await assertNoHorizontalOverflow(page);

    const rows = analyticsSheet.locator('[data-testid^="standings-row-"]');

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

    const completedCard = analyticsSheet.getByTestId('completed-match-0-r0-C1');

    await expect(completedCard).toContainText('第1コート');
    await expect(completedCard).toContainText('第1試合');
    await expect(completedCard).toContainText('21');
    await expect(completedCard).toContainText('18');
  });

  test('6. Conditional Match Timer & Reshuffle via ⋯ Menu', async ({
    page,
  }) => {
    await page.goto('/match');

    // Timer is hidden by default
    await expect(page.getByTestId('timer-display')).toHaveCount(0);

    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: '試合タイマーを表示' })
      .click();

    await expect(page.getByTestId('timer-display')).toHaveText('10:00');

    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: '試合タイマーを隠す' })
      .click();
    await expect(page.getByTestId('timer-display')).toHaveCount(0);

    // Reshuffle preserves scored Round 1 while changing unlocked Round 2
    await page.getByRole('button', { name: '次の試合' }).click();
    const initialRound2C1 = await readCourtPlayerLabels(page, 'C1');

    await page.getByRole('button', { name: '前の試合' }).click();
    await recordCourtScore(page, 'C1', 21, 15);
    const lockedRound1C1 = await readCourtPlayerLabels(page, 'C1');

    let reshuffledRound2C1: string[] = [];

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await page.getByRole('button', { name: 'メニュー', exact: true }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: '残り試合を再シャッフル' })
        .click();

      await page.getByRole('button', { name: '次の試合' }).click();
      reshuffledRound2C1 = await readCourtPlayerLabels(page, 'C1');
      await page.getByRole('button', { name: '前の試合' }).click();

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
    expect(await readCourtPlayerLabels(page, 'C1')).toEqual(lockedRound1C1);
  });

  test('7. QR / URL Share via ⋯ Menu (incl. 24-player 6-court QR) & Fresh Context Import', async ({
    page,
    browser,
  }) => {
    // First verify 24-player 6-court QR code renders cleanly
    await page.goto('/');
    await page
      .getByRole('group', { name: '参加人数クイック選択' })
      .getByRole('button', { name: '16', exact: true })
      .click();
    const incBtn = page.getByRole('button', { name: '参加人数を増やす' });

    for (let i = 0; i < 8; i += 1) {
      await incBtn.click();
    }

    await expect(page.getByText('24名', { exact: true })).toBeVisible();
    await page
      .getByRole('group', { name: 'コート数選択' })
      .getByRole('button', { name: '6面', exact: true })
      .click();
    await page.getByRole('button', { name: '対戦表を作成 →' }).click();
    await expect(page).toHaveURL(/\/match$/);

    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'QRコード・URLで共有' })
      .click();

    const shareDialog24 = page.getByRole('dialog');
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

    await shareDialog24.getByRole('button', { name: '閉じる' }).first().click();
    await expect(shareDialog24).toHaveCount(0);

    // Now test custom roster + recorded score round-trip import in a fresh browser context
    await clearAppStorage(page);
    await page.goto('/match');

    await page.getByRole('button', { name: 'メンバー', exact: true }).click();
    const rosterDialog = page.getByRole('dialog');
    const p1Input = rosterDialog.getByLabel('#1 の名前', { exact: true });

    await p1Input.fill('共有 選手');
    await p1Input.blur();
    await rosterDialog.getByRole('button', { name: '閉じる' }).click();

    await recordCourtScore(page, 'C1', 21, 19);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 19');

    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'QRコード・URLで共有' })
      .click();

    const shareDialog = page.getByRole('dialog');
    const shareUrl = await shareDialog
      .getByRole('textbox', { name: 'セッションを共有' })
      .inputValue();

    expect(shareUrl).toMatch(/\/match\?share=[A-Za-z0-9_-]+/);

    const viewport = page.viewportSize() ?? { width: 390, height: 844 };
    const freshContext = await browser.newContext({ viewport });

    try {
      const freshPage = await freshContext.newPage();
      await monitorPagePolicyViolations(freshPage);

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
        freshPage.locator('[data-court] button', { hasText: '#1 共有 選手' }),
      ).toHaveCount(1);
      assertNoPolicyViolations(freshPage);
    } finally {
      await freshContext.close();
    }
  });

  test('8. Share Import Overwrite Confirmation Dialog & Undo on Active Session', async ({
    page,
    browser,
  }) => {
    const viewport = page.viewportSize() ?? { width: 390, height: 844 };
    const singlesContext = await browser.newContext({ viewport });
    let singlesShareUrl: string;

    try {
      const singlesPage = await singlesContext.newPage();
      await monitorPagePolicyViolations(singlesPage);

      await singlesPage.goto('/');
      await singlesPage
        .getByRole('button', { name: 'シングルス', exact: true })
        .click();
      await singlesPage
        .getByRole('group', { name: '参加人数クイック選択' })
        .getByRole('button', { name: '4', exact: true })
        .click();
      await singlesPage
        .getByRole('group', { name: 'コート数選択' })
        .getByRole('button', { name: '1面', exact: true })
        .click();
      await singlesPage.getByRole('button', { name: '対戦表を作成 →' }).click();
      await expect(singlesPage).toHaveURL(/\/match$/);

      await singlesPage
        .getByRole('button', { name: 'メンバー', exact: true })
        .click();
      const rosterDialog = singlesPage.getByRole('dialog');
      const p1Input = rosterDialog.getByLabel('#1 の名前', { exact: true });

      await p1Input.fill('シングル 太郎');
      await p1Input.blur();
      await rosterDialog.getByRole('button', { name: '閉じる' }).click();

      await recordCourtScore(singlesPage, 'C1', 15, 11);
      await expect(singlesPage.getByTestId('court-score-C1')).toHaveText(
        '15 - 11',
      );

      await singlesPage
        .getByRole('button', { name: 'メニュー', exact: true })
        .click();
      await singlesPage
        .getByRole('dialog')
        .getByRole('button', { name: 'QRコード・URLで共有' })
        .click();
      const shareDialog = singlesPage.getByRole('dialog');

      singlesShareUrl = await shareDialog
        .getByRole('textbox', { name: 'セッションを共有' })
        .inputValue();
      expect(singlesShareUrl).toMatch(/\/match\?share=[A-Za-z0-9_-]+/);
      assertNoPolicyViolations(singlesPage);
    } finally {
      await singlesContext.close();
    }

    // Build an active doubles session on main page
    await page.goto('/match');
    await recordCourtScore(page, 'C1', 21, 15);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 15');
    await expect(
      page.locator('[data-court="C1"] button[data-highlighted]'),
    ).toHaveCount(4);

    // Navigating to ?share= prompts confirmation; canceling keeps current doubles session
    await page.goto(singlesShareUrl);
    await expect(page).toHaveURL(/\/match$/);
    expect(page.url()).not.toContain('share=');

    const cancelDialog = page.getByRole('dialog');

    await expect(cancelDialog).toContainText(
      '共有セッションを読み込みますか？',
    );
    await cancelDialog.getByRole('button', { name: '今のまま続ける' }).click();
    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 15');
    await expect(
      page.locator('[data-court="C1"] button[data-highlighted]'),
    ).toHaveCount(4);

    // Confirming overwrites with singles session, and Undo restores doubles session
    await page.goto(singlesShareUrl);
    const confirmDialog = page.getByRole('dialog');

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
      page.locator('[data-court="C1"] button[data-highlighted]'),
    ).toHaveCount(2);
    await expect(
      page.locator('button[data-highlighted]', { hasText: '#1 シングル 太郎' }),
    ).toHaveCount(1);

    await importedBanner.getByRole('button', { name: '元に戻す' }).click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '直前のセッションに戻しました' }),
    ).toBeVisible();
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 15');
    await expect(
      page.locator('[data-court="C1"] button[data-highlighted]'),
    ).toHaveCount(4);
    await expect(
      page.locator('button[data-highlighted]', { hasText: '#1 シングル 太郎' }),
    ).toHaveCount(0);
  });

  test('9. HTTP security headers, PWA Service Worker registration, QR SVG, and Referrer-Policy work without CSP violations', async ({
    browserName,
    page,
    playwright,
  }, testInfo) => {
    for (const endpoint of [
      '/',
      '/match',
      '/sw.js',
      '/registerSW.js',
      '/manifest.webmanifest',
    ]) {
      const response = await page.request.get(endpoint);

      expect(response.ok()).toBe(true);
      assertSecurityHeaders(response.headers());
    }

    await withIsolatedBrowserContext(
      playwright[browserName],
      {
        baseURL: testInfo.project.use.baseURL,
        viewport: page.viewportSize() ?? { width: 390, height: 844 },
      },
      async (_isolatedContext, swPage) => {
        const rootResponse = await swPage.goto('/');

        expect(rootResponse).not.toBeNull();
        assertSecurityHeaders(rootResponse?.headers() ?? {});

        // Verify Google Fonts stylesheet and external registerSW.js script are declared in head
        await expect(
          swPage.locator(
            'link[rel="stylesheet"][href*="fonts.googleapis.com"]',
          ),
        ).toHaveCount(1);
        await expect(
          swPage.locator('script[src="/registerSW.js"]'),
        ).toHaveCount(1);

        // Verify PWA Service Worker registers and activates cleanly under CSP
        const swScriptUrl = await swPage.evaluate(async () => {
          if (!('serviceWorker' in navigator)) {
            return null;
          }

          await navigator.serviceWorker.register('/sw.js', { scope: '/' });
          const registration = await navigator.serviceWorker.ready;

          return registration.active?.scriptURL ?? null;
        });

        expect(swScriptUrl).toMatch(/\/sw\.js$/);

        // Verify Referrer-Policy: no-referrer suppresses document.referrer even when navigating from a ?share= URL
        await Promise.all([
          swPage.waitForURL(/\/match$/),
          swPage.evaluate(() => {
            window.history.replaceState(
              null,
              '',
              '/?share=sensitive_player_snapshot',
            );
            const anchor = document.createElement('a');
            anchor.href = '/match';
            document.body.appendChild(anchor);
            anchor.click();
          }),
        ]);

        expect(await swPage.evaluate(() => document.referrer)).toBe('');

        // Reload and verify the active Service Worker controls the page while rendering dynamic inline styles & QR SVG
        await swPage.reload();
        await expect(swPage).toHaveURL(/\/match$/);
        expect(
          await swPage.evaluate(
            () => navigator.serviceWorker.controller?.scriptURL ?? null,
          ),
        ).toMatch(/\/sw\.js$/);

        await swPage
          .getByRole('button', { name: 'メニュー', exact: true })
          .click();
        await swPage
          .getByRole('dialog')
          .getByRole('button', { name: 'QRコード・URLで共有' })
          .click();

        const shareDialog = swPage.getByRole('dialog');
        const qrSvg = shareDialog.locator('svg').filter({
          has: swPage.locator('title', { hasText: 'セッションを共有' }),
        });

        await expect(qrSvg).toBeVisible();
        await shareDialog
          .getByRole('button', { name: '閉じる' })
          .first()
          .click();
        await expect(shareDialog).toHaveCount(0);

        await swPage
          .getByRole('button', { name: 'メニュー', exact: true })
          .click();
        await swPage
          .getByRole('dialog')
          .getByRole('button', { name: '公平性チェック' })
          .click();

        const analyticsDialog = swPage.getByRole('dialog');

        await expect(
          analyticsDialog.getByTestId('fairness-health-pill'),
        ).toBeVisible();
        await expect(
          analyticsDialog.locator('[data-testid^="fairness-player-bar-"]'),
        ).toHaveCount(8);
        await analyticsDialog.getByRole('button', { name: '閉じる' }).click();
        await expect(analyticsDialog).toHaveCount(0);

        assertNoPolicyViolations(swPage);
      },
    );
  });

  test('10. Offline PWA precaching serves / and /match reloads and core interactions while offline', async ({
    browserName,
    page,
    playwright,
  }, testInfo) => {
    await withIsolatedBrowserContext(
      playwright[browserName],
      {
        baseURL: testInfo.project.use.baseURL,
        viewport: page.viewportSize() ?? { width: 390, height: 844 },
      },
      async (isolatedContext, swPage) => {
        const pageErrors: string[] = [];

        swPage.on('pageerror', (error) => {
          pageErrors.push(`${error.name}: ${error.message}`);
        });

        await swPage.goto('/');
        await waitForControllingServiceWorker(swPage);

        // Confirm Workbox precached the app shell and static bundle assets
        const precachedPathnames = await swPage.evaluate(async () => {
          const cacheNames = await window.caches.keys();
          const precacheNames = cacheNames.filter((name) =>
            name.startsWith('workbox-precache'),
          );
          const pathnames: string[] = [];

          for (const cacheName of precacheNames) {
            const cache = await window.caches.open(cacheName);
            const requests = await cache.keys();

            for (const request of requests) {
              pathnames.push(new URL(request.url).pathname);
            }
          }

          return pathnames;
        });

        expect(
          precachedPathnames.some((pathname) =>
            pathname.endsWith('/index.html'),
          ),
        ).toBe(true);
        expect(
          precachedPathnames.some(
            (pathname) =>
              pathname.startsWith('/assets/') && pathname.endsWith('.js'),
          ),
        ).toBe(true);
        expect(
          precachedPathnames.some(
            (pathname) =>
              pathname.startsWith('/assets/') && pathname.endsWith('.css'),
          ),
        ).toBe(true);

        await isolatedContext.setOffline(true);

        try {
          await expect
            .poll(() => swPage.evaluate(() => navigator.onLine))
            .toBe(false);

          // Reload / while offline and verify Setup renders from Service Worker cache
          const rootReloadResponse = await swPage.reload();

          expect(rootReloadResponse?.fromServiceWorker()).toBe(true);
          await expect(swPage).toHaveURL(/\/$/);
          await expect(
            swPage.getByRole('heading', { level: 1, name: 'Rally Draw' }),
          ).toBeVisible();
          expect(
            await swPage.evaluate(
              () => navigator.serviceWorker.controller?.scriptURL ?? null,
            ),
          ).toMatch(/\/sw\.js$/);

          // Run core setup -> match -> score -> next round interactions offline
          await swPage
            .getByRole('group', { name: '参加人数クイック選択' })
            .getByRole('button', { name: '4', exact: true })
            .click();
          await swPage
            .getByRole('group', { name: 'コート数選択' })
            .getByRole('button', { name: '1面', exact: true })
            .click();
          await swPage.getByRole('button', { name: '対戦表を作成 →' }).click();
          await expect(swPage).toHaveURL(/\/match$/);

          const roundHeading = swPage.getByRole('heading', { level: 1 });

          await expect(roundHeading).toContainText('第 1 試合');
          await recordCourtScore(swPage, 'C1', 21, 17);
          await expect(swPage.getByTestId('court-score-C1')).toHaveText(
            '21 - 17',
          );

          await swPage.getByRole('button', { name: '次の試合' }).click();
          await expect(roundHeading).toContainText('第 2 試合');

          // Reload /match directly while offline to verify Workbox navigateFallback & localStorage persistence
          const matchReloadResponse = await swPage.reload();

          expect(matchReloadResponse?.fromServiceWorker()).toBe(true);
          await expect(swPage).toHaveURL(/\/match$/);
          await expect(swPage.getByRole('heading', { level: 1 })).toContainText(
            '第 2 試合',
          );
          expect(
            await swPage.evaluate(
              () => navigator.serviceWorker.controller?.scriptURL ?? null,
            ),
          ).toMatch(/\/sw\.js$/);

          await swPage.getByRole('button', { name: '前の試合' }).click();
          await expect(swPage.getByRole('heading', { level: 1 })).toContainText(
            '第 1 試合',
          );
          await expect(swPage.getByTestId('court-score-C1')).toHaveText(
            '21 - 17',
          );
        } finally {
          await isolatedContext.setOffline(false);
        }

        expect(pageErrors).toEqual([]);
        assertNoPolicyViolations(swPage);
      },
    );
  });

  test('11. Accessibility audit (axe-core) reports zero serious/critical violations across core screens and dialogs', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Rally Draw' }),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(page, 'Setup');

    await page.getByRole('button', { name: /詳細オプション/ }).click();
    await expect(
      page.getByRole('switch', { name: 'レベルバランス考慮' }),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(
      page,
      'Setup (expanded options)',
    );

    // Use 9 players across 2 courts so WaitingQueueCard also renders on Match Board
    await page.getByRole('button', { name: '参加人数を増やす' }).click();
    await expect(page.getByText('9名', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '対戦表を作成 →' }).click();
    await expect(page).toHaveURL(/\/match$/);
    await expect(
      page.getByRole('heading', { name: '待機中・1名' }),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(page, 'Match Board');

    // Audit ScoreEntryModal and record a score so AnalyticsSheet standings & history are populated
    await page.getByRole('button', { name: '第1コート スコア入力' }).click();
    const scoreModal = page.getByRole('dialog');
    await expect(scoreModal).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(page, 'ScoreEntryModal');

    await scoreModal.getByRole('spinbutton', { name: '上段' }).fill('21');
    await scoreModal.getByRole('spinbutton', { name: '下段' }).fill('18');
    await scoreModal.getByRole('button', { name: '保存' }).click();
    await expect(scoreModal).toHaveCount(0);
    await expect(page.getByTestId('court-score-C1')).toHaveText('21 - 18');

    // Audit RosterSheet
    await page.getByRole('button', { name: 'メンバー', exact: true }).click();
    const rosterDialog = page.getByRole('dialog');
    await expect(
      rosterDialog.getByRole('heading', { name: 'メンバー調整' }),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(page, 'RosterSheet');
    await rosterDialog.getByRole('button', { name: '閉じる' }).click();
    await expect(rosterDialog).toHaveCount(0);

    // Audit MatchMenuSheet
    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    const menuDialog = page.getByRole('dialog');
    await expect(
      menuDialog.getByRole('heading', { name: 'メニュー' }),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(page, 'MatchMenuSheet');

    // Audit AnalyticsSheet (fairness tab and standings tab)
    await menuDialog.getByRole('button', { name: '公平性チェック' }).click();
    const analyticsDialog = page.getByRole('dialog');
    await expect(
      analyticsDialog.getByTestId('fairness-health-pill'),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(
      page,
      'AnalyticsSheet (fairness)',
    );

    await analyticsDialog.getByRole('tab', { name: '戦績・履歴' }).click();
    await expect(
      analyticsDialog.locator('[data-testid^="standings-row-"]').first(),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(
      page,
      'AnalyticsSheet (standings)',
    );
    await analyticsDialog.getByRole('button', { name: '閉じる' }).click();
    await expect(analyticsDialog).toHaveCount(0);

    // Audit ShareSessionDialog
    await page.getByRole('button', { name: 'メニュー', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'QRコード・URLで共有' })
      .click();
    const shareDialog = page.getByRole('dialog');
    await expect(
      shareDialog.locator('svg').filter({
        has: page.locator('title', { hasText: 'セッションを共有' }),
      }),
    ).toBeVisible();
    await assertNoSeriousOrCriticalA11yViolations(page, 'ShareSessionDialog');
    await shareDialog.getByRole('button', { name: '閉じる' }).first().click();
    await expect(shareDialog).toHaveCount(0);
  });
});
