import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STITCH_MCP_URL = 'https://stitch.googleapis.com/mcp/v2';
const PROJECT_TITLE = 'Rally Draw';
const POLL_INTERVAL_MS = 10_000;
const MAX_POLL_ATTEMPTS = 24;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESIGN_MD_PATH = path.join(__dirname, 'DESIGN.md');
const DESIGNS_DIR = path.join(__dirname, 'designs');
const METADATA_PATH = path.join(__dirname, 'metadata.json');

const SCREEN_SPECS = [
  {
    id: 'setup',
    route: '/',
    title: 'Setup',
    expectedPathHint: 'setup',
    prompt: [
      'Design a calm, minimal, mobile-first (390x844) Japanese Badminton Match Setup screen ("setup", route /) strictly following DESIGN.md ("Rally Draw Clean Court").',
      'CRITICAL EXCLUSIONS: NO bottom navigation tab bar, NO dark/light theme toggle button, NO JP/EN language toggle button, NO range slider, NO C1-C6 6-card grid.',
      'Layout from top to bottom on soft off-white canvas (#f6f8f6) with generous whitespace:',
      '1. Clean minimal top header: small deep-forest (#0f5132) shuttle icon + "Rally Draw" title on the left, subtle helper caption on the right.',
      '2. Segmented control on #edf1ee track: "ダブルス" (selected, #0f5132 active fill) and "シングルス".',
      '3. Single clean white card (#ffffff, 1px #d5ded9 border, rounded-2xl) grouping the 3 core parameters cleanly with subtle dividers:',
      '   - Row A "参加人数": large tabular "8名" with clean 44px "-" and "+" stepper buttons, plus compact quick-pick chips (4, 6, 8, 12, 16) right underneath (8 selected in #e3efe8 / #0f5132).',
      '   - Row B "コート数": clean pill selector for "1面" through "6面" ("2面" selected in #0f5132 white text) with a quiet hint "8名なら最大2面で同時進行".',
      '   - Row C "試合数（ラウンド）": label on left, "-" "10試合" "+" stepper on right.',
      '4. Collapsed optional accordion card (#ffffff, 1px #d5ded9 border, rounded-xl): "詳細オプション（メンバー名・タイマー・バランス）" with right chevron and subtle summary "未設定（番号で開始）".',
      '5. Bottom anchored full-width primary CTA button (#0f5132 background, #ffffff bold text, height 52px, rounded-2xl): "対戦表を作成 →".',
      'Save the generated HTML screen under screens/setup/Setup.html.',
    ].join('\n'),
  },
  {
    id: 'match',
    route: '/match',
    title: 'Match',
    expectedPathHint: 'match',
    prompt: [
      'Design a calm, ultra-legible, mobile-first (390x844) Japanese Live Badminton Match Board screen ("match", route /match) strictly following DESIGN.md ("Rally Draw Clean Court").',
      'CRITICAL EXCLUSIONS: NO bottom navigation tab bar, NO dark/light toggle, NO JP/EN toggle, NO permanent timer card, NO heavy green SVG court background boxes, NO "TEAM A / TEAM B" labels, NO A/B/C rank badges.',
      'Layout from top to bottom on #f6f8f6 canvas:',
      '1. Slim top app bar (#ffffff/95, subtle bottom border):',
      '   - Left: compact back/edit button "← 条件設定" (#4b5b53).',
      '   - Center: subtle status pill "8名・2面" in tabular font.',
      '   - Right: compact pill button "メンバー" and a circular overflow menu button "⋯".',
      '2. Clean single-row Round Navigator bar:',
      '   - Left 44px button "◀", center prominent bold title "第 1 試合 / 全10試合", right 44px primary-tinted button "次の試合 ▶".',
      '3. Two clean white Court Match Cards (#ffffff, 1px #d5ded9 border, rounded-2xl, p-4) for "第1コート" and "第2コート":',
      '   - Card header: deep forest green badge (#0f5132, white text) "第1コート" on the left; recorded score pill "21 - 18" (#e3efe8 bg, #0f5132 mono bold) or subtle outline button "スコア入力" on the right.',
      '   - Top pair row and Bottom pair row separated by a horizontal dashed net divider line (#d5ded9) with a centered "VS" pill.',
      '4. Compact "待機中" card at the bottom (#edf1ee surface, rounded-2xl, p-3.5) with "+ 途中参加・休憩調整" button and waiting player chips.',
      'Save the generated HTML screen under screens/match/Match.html.',
    ].join('\n'),
  },
  {
    id: 'roster',
    route: '/match#roster',
    title: 'Roster Sheet',
    expectedPathHint: 'roster',
    prompt: [
      'Design a mobile-first (390x844) Japanese Bottom Sheet overlay screen ("roster") strictly following DESIGN.md ("Rally Draw Clean Court"), showing the on-demand "メンバー調整" bottom sheet sliding up over the Match Board.',
      'CRITICAL EXCLUSIONS: NO bottom navigation tab bar, NO dark/light toggle, NO JP/EN toggle, NO A/B/C skill tier buttons when tier balance is off.',
      'Layout:',
      '1. Top 20% of viewport: dimmed peek of the Match Board header underneath a soft scrim (rgba(20,28,24,0.4)).',
      '2. Bottom 80% of viewport: clean white Bottom Sheet (#ffffff, rounded-t-3xl, top drag handle):',
      '   - Sheet header: title "メンバー調整" + subtle pill "参加中 8名 / 全8名" on left, close "×" button on right.',
      '   - Quick-add bar: clean rounded input "途中参加の名前（空欄で自動追加）" + deep forest green button (#0f5132, white text) "+ 追加".',
      '   - Clean scrollable member rows with "#1" number tag, editable name, tabular game count, and Active/Break toggle pill ("参加中" in #e3efe8/#0f5132, or "休憩中" in #fef3c7/#78350f).',
      'Save the generated HTML screen under screens/roster/RosterSheet.html.',
    ].join('\n'),
  },
  {
    id: 'fairness',
    route: '/match#fairness',
    title: 'Fairness Sheet',
    expectedPathHint: 'fairness',
    prompt: [
      'Design a mobile-first (390x844) Japanese Bottom Sheet overlay screen ("fairness") strictly following DESIGN.md ("Rally Draw Clean Court"), showing secondary features ("⋯ メニュー" -> "公平性チェック" / "戦績・履歴") over a dimmed Match Board background.',
      'CRITICAL EXCLUSIONS: NO bottom navigation tab bar, NO dark/light toggle, NO JP/EN toggle.',
      'Layout:',
      '1. Top 22% of viewport: dimmed peek of the Match Board header and 第1コート card underneath a soft dark scrim (rgba(20,28,24,0.4)).',
      '2. Bottom 78% of viewport: crisp white Bottom Sheet (#ffffff, rounded-t-3xl, grab handle bar at top):',
      '   - Segmented sheet switcher at top: active tab "公平性チェック" alongside "戦績・履歴", close "×" button, and health badge "バランス良好".',
      '   - Compact metric summary tiles (#edf1ee rounded-xl tiles, tabular JetBrains Mono): "試合数差", "最大連続休憩", "ペア網羅率".',
      '   - Horizontal player game/rest distribution list ("出場・休憩バランス") with forest-green (#0f5132) game bars, amber rest bars, and tabular "4試合 / 1休" counts.',
      '   - Subtle footer action row inside sheet: "QRコードで共有" and "残り試合を再シャッフル" secondary buttons.',
      'Save the generated HTML screen under screens/fairness/FairnessSheet.html.',
    ].join('\n'),
  },
];

let rpcRequestId = 1;

function getApiKey() {
  const apiKey = process.env.STITCH_API_KEY;

  if (!apiKey) {
    throw new Error(
      'STITCH_API_KEY environment variable is required at runtime.',
    );
  }

  return apiKey;
}

async function callStitchTool(apiKey, toolName, args = {}) {
  const response = await fetch(STITCH_MCP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Goog-Api-Key': apiKey,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: rpcRequestId++,
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: args,
      },
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    throw new Error(
      `Stitch MCP HTTP ${response.status} while calling ${toolName}`,
    );
  }

  const payload = await response.json();

  if (payload.error) {
    throw new Error(
      `Stitch MCP RPC error (${toolName}): ${JSON.stringify(payload.error)}`,
    );
  }

  if (payload.result?.isError) {
    throw new Error(
      `Stitch tool error (${toolName}): ${JSON.stringify(payload.result)}`,
    );
  }

  if (payload.result?.structuredContent) {
    return payload.result.structuredContent;
  }

  const firstText = payload.result?.content?.[0]?.text;

  if (!firstText) {
    return {};
  }

  try {
    return JSON.parse(firstText);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(
      `Failed to parse JSON response from Stitch tool "${toolName}": ${message}. Response snippet: ${firstText.slice(0, 200)}`,
      { cause: error },
    );
  }
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function extractProjectId(projectResource) {
  const rawName = projectResource?.name || projectResource?.projectId || '';

  return rawName.replace(/^projects\//, '');
}

function findExistingScreenNode(nodes, spec, claimedNodeNames = new Set()) {
  const hint = spec.expectedPathHint.toLowerCase();

  return (
    nodes.find((node) => {
      if (node.sourceType !== 'SCREEN' || claimedNodeNames.has(node.name)) {
        return false;
      }

      const uri = (node.sourceUri || '').toLowerCase();
      const title = (node.title || '').toLowerCase();

      return (
        !uri.startsWith('placeholder://') &&
        (uri.includes(hint) || title.includes(hint))
      );
    }) || null
  );
}

function findNewlyGeneratedScreenNode(nodes, spec, knownNodeNames) {
  const screenNodes = nodes.filter((node) => node.sourceType === 'SCREEN');

  const newReadyNode = screenNodes.find(
    (node) =>
      !knownNodeNames.has(node.name) &&
      node.sourceUri &&
      !node.sourceUri.startsWith('placeholder://'),
  );

  if (newReadyNode) {
    return newReadyNode;
  }

  return findExistingScreenNode(screenNodes, spec);
}

async function ensureProject(apiKey) {
  const listResult = await callStitchTool(apiKey, 'project_list', {});
  const projects = listResult.projects || [];
  let project = projects.find((entry) => entry.title === PROJECT_TITLE);

  if (!project) {
    project = await callStitchTool(apiKey, 'project_create', {
      title: PROJECT_TITLE,
    });
  }

  const projectId = extractProjectId(project);

  if (!projectId) {
    throw new Error('Failed to resolve Stitch projectId');
  }

  return projectId;
}

async function waitForScreenGeneration(
  apiKey,
  projectId,
  spec,
  knownNodeNames,
) {
  const sent = await callStitchTool(apiKey, 'conversation_send_message', {
    projectId,
    contextPaths: ['DESIGN.md'],
    text: spec.prompt,
    waitForCompletion: false,
  });

  const conversationName = sent.conversation?.name || sent.conversationId || '';
  const conversationId = conversationName.split('/').pop();

  for (let attempt = 1; attempt <= MAX_POLL_ATTEMPTS; attempt++) {
    await sleep(POLL_INTERVAL_MS);

    const [convsResult, msgsResult, canvasResult] = await Promise.all([
      callStitchTool(apiKey, 'conversation_list', { projectId }),
      conversationId
        ? callStitchTool(apiKey, 'conversation_list_messages', {
            projectId,
            conversationId,
          })
        : Promise.resolve({}),
      callStitchTool(apiKey, 'canvas_list', { projectId }),
    ]);

    const conversation = (convsResult.conversations || []).find(
      (item) =>
        (item.name || '').endsWith(`/${conversationId}`) ||
        item.conversationId === conversationId,
    );
    const state = conversation?.state || 'UNKNOWN';
    const nodes = canvasResult.canvasNodes || [];
    const matchedNode = findNewlyGeneratedScreenNode(
      nodes,
      spec,
      knownNodeNames,
    );
    const messageCount = (msgsResult.conversationMessages || []).length;

    console.log(
      `[${spec.id}] poll #${attempt}: state=${state}, messages=${messageCount}, matched=${matchedNode?.sourceUri || 'pending'}`,
    );

    if (state !== 'ACTIVE' && matchedNode) {
      return { node: matchedNode, canvasNodes: nodes };
    }

    if (state === 'IDLE' && !matchedNode && attempt >= 3) {
      return { node: null, canvasNodes: nodes };
    }
  }

  throw new Error(
    `Timed out waiting for Stitch screen "${spec.id}" after ${(MAX_POLL_ATTEMPTS * POLL_INTERVAL_MS) / 1000}s`,
  );
}

async function fetchBundledScreenHtml(apiKey, projectId, sourceUri) {
  try {
    const rendered = await callStitchTool(apiKey, 'canvas_render', {
      projectId,
      path: sourceUri,
      sourceType: 'SCREEN',
    });

    if (typeof rendered?.processedHtml === 'string' && rendered.processedHtml) {
      return rendered.processedHtml;
    }
  } catch {
    // Fall back to raw file_get when canvas_render is unavailable
  }

  const fileResult = await callStitchTool(apiKey, 'file_get', {
    projectId,
    paths: [sourceUri],
    allowMissing: false,
  });

  const htmlEntry = fileResult.fileEntries?.[0];

  if (!htmlEntry?.content) {
    throw new Error(`No HTML content returned for ${sourceUri}`);
  }

  return htmlEntry.content;
}

async function saveScreenAssets(apiKey, projectId, spec, node, fileEntries) {
  const targetHtmlPath = path.join(DESIGNS_DIR, `${spec.id}.html`);
  const htmlContent = await fetchBundledScreenHtml(
    apiKey,
    projectId,
    node.sourceUri,
  );

  await fs.writeFile(targetHtmlPath, htmlContent, 'utf8');

  let pngFileName = null;
  const screenshotPathHint = node.sourceUri.replace(/\.html$/i, '.png');
  const matchingPngEntry = fileEntries.find(
    (entry) =>
      entry.path === screenshotPathHint ||
      (entry.path.toLowerCase().includes(spec.id) &&
        entry.path.toLowerCase().endsWith('.png')),
  );

  if (matchingPngEntry) {
    const pngResult = await callStitchTool(apiKey, 'file_get', {
      projectId,
      paths: [matchingPngEntry.path],
      allowMissing: true,
    });
    const pngEntry = pngResult.fileEntries?.[0];

    if (pngEntry?.data) {
      pngFileName = `${spec.id}.png`;
      await fs.writeFile(
        path.join(DESIGNS_DIR, pngFileName),
        Buffer.from(pngEntry.data, 'base64'),
      );
    }
  } else {
    const screenshotUrl =
      node.screenshot?.downloadUrl || node.thumbnailScreenshot?.downloadUrl;

    if (screenshotUrl) {
      let parsedUrl;

      try {
        parsedUrl = new URL(screenshotUrl);
      } catch {
        throw new Error(
          `Invalid screenshot URL for screen "${spec.id}": ${String(screenshotUrl).slice(0, 200)}`,
        );
      }

      if (parsedUrl.protocol !== 'https:') {
        throw new Error(
          `Refusing non-HTTPS screenshot URL for screen "${spec.id}" (${parsedUrl.protocol})`,
        );
      }

      const imgResponse = await fetch(parsedUrl, {
        signal: AbortSignal.timeout(30_000),
      });

      if (imgResponse.ok) {
        const buffer = Buffer.from(await imgResponse.arrayBuffer());
        pngFileName = `${spec.id}.png`;
        await fs.writeFile(path.join(DESIGNS_DIR, pngFileName), buffer);
      }
    }
  }

  return {
    id: spec.id,
    route: spec.route,
    title: node.title || spec.title,
    canvasNode: node.name,
    sourceUri: node.sourceUri,
    htmlFile: `designs/${spec.id}.html`,
    ...(pngFileName ? { pngFile: `designs/${pngFileName}` } : {}),
    bytes: Buffer.byteLength(htmlContent, 'utf8'),
    deviceType: node.deviceType || 'MOBILE',
    width: node.width || 390,
    height: node.height || 884,
  };
}

async function main() {
  const forceRegenerate = process.argv.includes('--force');
  const apiKey = getApiKey();

  await fs.mkdir(DESIGNS_DIR, { recursive: true });

  const projectId = await ensureProject(apiKey);
  console.log(`Using Stitch project "${PROJECT_TITLE}" (${projectId})`);

  const designMarkdown = await fs.readFile(DESIGN_MD_PATH, 'utf8');
  await callStitchTool(apiKey, 'file_save', {
    projectId,
    files: [
      {
        path: 'DESIGN.md',
        content: designMarkdown,
        mimeType: 'text/markdown',
      },
    ],
  });
  console.log('Uploaded .stitch/DESIGN.md -> DESIGN.md');

  const initialCanvas = await callStitchTool(apiKey, 'canvas_list', {
    projectId,
  });
  let currentNodes = initialCanvas.canvasNodes || [];
  const knownNodeNames = new Set(currentNodes.map((node) => node.name));
  const claimedNodeNames = new Set();
  const syncedScreens = [];

  for (const spec of SCREEN_SPECS) {
    let node = forceRegenerate
      ? null
      : findExistingScreenNode(currentNodes, spec, claimedNodeNames);

    if (node) {
      console.log(
        `[${spec.id}] reusing existing Stitch canvas node (${node.sourceUri})`,
      );
      claimedNodeNames.add(node.name);
    } else {
      console.log(`[${spec.id}] generating screen in Stitch...`);
      const generated = await waitForScreenGeneration(
        apiKey,
        projectId,
        spec,
        knownNodeNames,
      );

      if (!generated.node) {
        throw new Error(
          `Stitch conversation completed without producing a screen node for "${spec.id}"`,
        );
      }

      node = generated.node;
      currentNodes = generated.canvasNodes;
      knownNodeNames.add(node.name);
      claimedNodeNames.add(node.name);
    }

    const fileListResult = await callStitchTool(apiKey, 'file_list', {
      projectId,
    });
    const screenMetadata = await saveScreenAssets(
      apiKey,
      projectId,
      spec,
      node,
      fileListResult.fileEntries || [],
    );
    syncedScreens.push(screenMetadata);
    console.log(
      `[${spec.id}] saved ${screenMetadata.htmlFile} (${screenMetadata.bytes} bytes)`,
    );
  }

  const metadata = {
    projectId,
    title: PROJECT_TITLE,
    syncedAt: new Date().toISOString(),
    screens: syncedScreens,
  };

  await fs.writeFile(
    METADATA_PATH,
    `${JSON.stringify(metadata, null, 2)}\n`,
    'utf8',
  );
  console.log(`Wrote ${path.relative(process.cwd(), METADATA_PATH)}`);
}

await main();
