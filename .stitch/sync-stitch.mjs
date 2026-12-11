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
    route: '/settings',
    title: 'Setup',
    expectedPathHint: 'setup',
    prompt: [
      'Design a mobile-first (390x844) Japanese Badminton Match Setup screen ("setup", route /settings) strictly following DESIGN.md.',
      'Requirements:',
      '- Safe-area top header with "Rally Draw" title, gymnasium dark mode toggle button, and JP/EN language toggle pill.',
      '- Singles/Doubles segmented switch (シングルス / ダブルス).',
      '- Player count card with large tabular count "8名", "-" and "+" 44px stepper buttons, and range slider (2-24).',
      '- C1-C6 court selection grid (3x2) showing court codes C1..C6 and Japanese status pills (使用中 / 待機 / 空き).',
      '- Match timer preset (10:00) and target rounds controls.',
      '- Full-width docked primary CTA "試合開始" anchored cleanly above a 4-tab bottom navigation bar (対戦表, 名簿, 成績・履歴, 設定) with active state on 設定.',
      'Save the generated HTML screen under screens/setup/Setup.html.',
    ].join('\n'),
  },
  {
    id: 'match',
    route: '/match',
    title: 'Match',
    expectedPathHint: 'match',
    prompt: [
      'Design a mobile-first (390x844) Japanese Live Badminton Match Board screen ("match", route /match) strictly following DESIGN.md.',
      'Requirements:',
      '- Safe-area top header with "Rally Draw" title, gymnasium dark mode toggle button, and JP/EN language toggle pill.',
      '- Scrollable round selector tabs (第1ラウンド, 第2ラウンド, 第3ラウンド).',
      '- Compact countdown timer bar displaying "10:00" in tabular JetBrains Mono with play/pause and reset buttons.',
      '- Two matte BWF emerald (#0d5c4b) badminton court diagrams labeled "C1" and "C2" with crisp white court boundary lines and center net.',
      '- Inside each court card: Team A vs Team B player pills with tabular match count badges (e.g. 1試合) and an inline "スコア記録" button.',
      '- Warm amber (#fef3c7 / #78350f) "待機・休憩中" waiting player queue section below the court cards.',
      '- 4-tab bottom navigation bar (対戦表, 名簿, 成績・履歴, 設定) with active state on 対戦表.',
      'Save the generated HTML screen under screens/match/Match.html.',
    ].join('\n'),
  },
  {
    id: 'players',
    route: '/players',
    title: 'Players',
    expectedPathHint: 'players',
    prompt: [
      'Design a mobile-first (390x844) Japanese Badminton Player Roster screen ("players", route /players) strictly following DESIGN.md.',
      'Requirements:',
      '- Safe-area top header with "Rally Draw" title, gymnasium dark mode toggle button, and JP/EN language toggle pill.',
      '- Top quick-add input bar "途中参加を追加" with submit button and a QR share trigger button ("QR共有").',
      '- Player roster list rows with editable player nickname input, A/B/C skill tier pill tags, active/break toggle switch (参加中 / 休憩中), and tabular match/rest counters (e.g. 3試合 / 1休).',
      '- Proper spacing above a 4-tab bottom navigation bar (対戦表, 名簿, 成績・履歴, 設定) with active state on 名簿.',
      'Save the generated HTML screen under screens/players/Players.html.',
    ].join('\n'),
  },
  {
    id: 'history',
    route: '/history',
    title: 'History',
    expectedPathHint: 'history',
    prompt: [
      'Design a mobile-first (390x844) Japanese Badminton History & Leaderboard screen ("history", route /history) strictly following DESIGN.md.',
      'Requirements:',
      '- Safe-area top header with "Rally Draw" title, gymnasium dark mode toggle button, and JP/EN language toggle pill.',
      '- Fairness Audit summary card displaying tabular metrics: 試合数差 (0), 最大連続休憩 (1), and ペア網羅率 (92%).',
      '- Ranked standings table with columns: 順位, 選手, 試合, 勝敗 (W-L), 得失点差 (±) in tabular numerals.',
      '- Completed match score cards with court badges (C1, C2), player pairings, and tabular final scores (e.g. 21 - 16).',
      '- Proper spacing above a 4-tab bottom navigation bar (対戦表, 名簿, 成績・履歴, 設定) with active state on 成績・履歴.',
      'Save the generated HTML screen under screens/history/History.html.',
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

function findExistingScreenNode(nodes, spec, claimedNodeNames) {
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

  return findExistingScreenNode(screenNodes, spec, knownNodeNames);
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

async function saveScreenAssets(apiKey, projectId, spec, node, fileEntries) {
  const targetHtmlPath = path.join(DESIGNS_DIR, `${spec.id}.html`);
  const fileResult = await callStitchTool(apiKey, 'file_get', {
    projectId,
    paths: [node.sourceUri],
    allowMissing: false,
  });

  const htmlEntry = fileResult.fileEntries?.[0];

  if (!htmlEntry?.content) {
    throw new Error(`No HTML content returned for ${node.sourceUri}`);
  }

  await fs.writeFile(targetHtmlPath, htmlEntry.content, 'utf8');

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
    bytes: Buffer.byteLength(htmlEntry.content, 'utf8'),
    deviceType: node.deviceType || 'MOBILE',
    width: node.width || 390,
    height: node.height || 844,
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
