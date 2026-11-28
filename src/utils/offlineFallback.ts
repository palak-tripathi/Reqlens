import { DEMO_USER } from '../../shared/demoUser';
import type {
  ActivityEvent,
  ApiKeySummary,
  AskAgentResponse,
  ConflictData,
  DashboardSummary,
  ExecutiveSummaryResponse,
  ExtractedItemRecord,
  GapData,
  NumberedLine,
  OpenQuestionData,
  ProjectSummary,
  RequirementCategory,
  RequirementData,
  ReviewStatus,
  StakeholderData,
  TranscriptDetailResponse,
  TranscriptRecord,
  User,
  UserStoryData,
  WebhookSummary,
} from '../types/reqlens';
import {
  maskApiKey,
  sanitizeHeaderName,
  sanitizePlainText,
  sanitizeTranscriptText,
  validateHttpsWebhookUrl,
} from './sanitize';
import { normalizeTranscriptLines } from './transcript';

interface OfflineAccount {
  user: User;
  password: string;
}

interface OfflineStore {
  user: User | null;
  accounts: Map<string, OfflineAccount>;
  projects: ProjectSummary[];
  transcripts: Array<TranscriptRecord & { originalText: string }>;
  items: ExtractedItemRecord[];
  apiKeys: ApiKeySummary[];
  webhooks: WebhookSummary[];
}

const initialAccounts = new Map<string, OfflineAccount>();
if (DEMO_USER.enabled && import.meta.env.DEV) {
  const email = DEMO_USER.email.trim().toLowerCase();
  initialAccounts.set(email, {
    user: {
      id: 'demo-user-01',
      uid: 'demo-uid-01',
      email,
      displayName: DEMO_USER.displayName,
      authProvider: 'email',
    },
    password: DEMO_USER.password,
  });
}

const store: OfflineStore = {
  user: null,
  accounts: initialAccounts,
  projects: [],
  transcripts: [],
  items: [],
  apiKeys: [],
  webhooks: [],
};

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function ensureUser(): User {
  if (!store.user) {
    store.user = {
      id: 'offline-user-1',
      uid: 'offline-uid-1',
      email: 'analyst@reqlens.local',
      displayName: 'ReqLens Analyst',
      authProvider: 'email',
    };
  }
  return store.user;
}

function computeProjectStats(project: ProjectSummary): ProjectSummary {
  const txList = store.transcripts.filter((t) => t.projectId === project.id);
  const txIds = new Set(txList.map((t) => t.id));
  const itemsForProject = store.items.filter((it) => txIds.has(it.transcriptId));
  return {
    ...project,
    transcriptCount: txList.length,
    completedCount: txList.filter((t) => t.processingStatus === 'completed').length,
    pendingReviewCount: itemsForProject.filter(
      (it) => it.reviewStatus === 'pending' || it.reviewStatus === 'unverified',
    ).length,
  };
}

function runHeuristicExtraction(
  transcriptId: string,
  projectId: string,
  userId: string,
  lines: NumberedLine[],
): ExtractedItemRecord[] {
  const createdAt = nowIso();
  const extracted: ExtractedItemRecord[] = [];
  const speakerLines = new Map<string, { lines: number[]; statements: string[]; reqCodes: string[] }>();

  let frCount = 0;
  let nfrCount = 0;
  let compCount = 0;

  const paymentOnlineLines: number[] = [];
  const paymentCodLines: number[] = [];
  let onlineStakeholder = 'Product Owner';
  let codStakeholder = 'Finance Manager';

  for (const line of lines) {
    const speakerMatch = line.text.match(/^([A-Za-z][A-Za-z0-9 ()/_.-]{1,40}):\s*(.+)$/);
    const speaker = speakerMatch ? speakerMatch[1].trim() : 'Stakeholder';
    const content = speakerMatch ? speakerMatch[2].trim() : line.text.trim();
    if (!content) continue;

    if (!speakerLines.has(speaker)) {
      speakerLines.set(speaker, { lines: [], statements: [], reqCodes: [] });
    }
    const bucket = speakerLines.get(speaker)!;
    bucket.lines.push(line.lineNumber);
    bucket.statements.push(`L${line.lineNumber}: ${content.slice(0, 140)}`);

    const lower = content.toLowerCase();
    if (/(upi|credit card|debit card|online payment|stripe|razorpay)/i.test(lower)) {
      paymentOnlineLines.push(line.lineNumber);
      onlineStakeholder = speaker;
    }
    if (/(cash on delivery|cod only|no online payment|not be available)/i.test(lower)) {
      paymentCodLines.push(line.lineNumber);
      codStakeholder = speaker;
    }

    if (
      /(undecided|not decided|not discussed|not finalized|we have not|haven't decided)/i.test(lower)
    ) {
      continue;
    }

    let category: RequirementCategory = 'functional';
    if (/(gdpr|soc 2|pci|hipaa|compliance|audit|retention|privacy|legal|regulatory)/i.test(lower)) {
      category = 'compliance';
    } else if (/(fast|latency|second|responsive|mobile|performance|concurrent|scalable|uptime|secure|security|encrypt)/i.test(lower)) {
      category = 'non_functional';
    }

    let code: string;
    if (category === 'compliance') {
      compCount += 1;
      code = `COMP-${String(compCount).padStart(2, '0')}`;
    } else if (category === 'non_functional') {
      nfrCount += 1;
      code = `NFR-${String(nfrCount).padStart(2, '0')}`;
    } else {
      frCount += 1;
      code = `FR-${String(frCount).padStart(2, '0')}`;
    }

    bucket.reqCodes.push(code);
    const reqData: RequirementData = {
      category,
      title: content.split(/[.!?]/)[0].slice(0, 64),
      description: content,
      priority: /(must|only|required|critical|mandatory)/i.test(lower) ? 'high' : 'unspecified',
      stakeholder: speaker,
    };

    extracted.push({
      id: makeId('item'),
      transcriptId,
      projectId,
      userId,
      itemType: 'requirement',
      displayCode: code,
      itemData: reqData,
      sourceLines: [line.lineNumber],
      reviewStatus: 'pending',
      sortOrder: extracted.length,
      createdAt,
      updatedAt: createdAt,
    });
  }

  if (paymentOnlineLines.length > 0 && paymentCodLines.length > 0) {
    const combinedLines = Array.from(new Set([...paymentOnlineLines, ...paymentCodLines])).sort(
      (a, b) => a - b,
    );
    const conflictData: ConflictData = {
      conflictType: 'payment_method',
      title: 'Contradictory Payment Mode Directives',
      statementA: lines.find((l) => l.lineNumber === paymentOnlineLines[0])?.text || 'Online payments required.',
      statementALines: paymentOnlineLines,
      stakeholderA: onlineStakeholder,
      statementB: lines.find((l) => l.lineNumber === paymentCodLines[0])?.text || 'Cash on Delivery only.',
      statementBLines: paymentCodLines,
      stakeholderB: codStakeholder,
      explanation: 'Online payment support conflicts directly with a Cash on Delivery only directive.',
      clarificationQuestion: 'Should launch support online payments, Cash on Delivery only, or both?',
      resolutionStatus: 'unresolved',
    };

    extracted.push({
      id: makeId('item'),
      transcriptId,
      projectId,
      userId,
      itemType: 'conflict',
      displayCode: 'CONF-01',
      itemData: conflictData,
      sourceLines: combinedLines,
      reviewStatus: 'pending',
      sortOrder: extracted.length,
      createdAt,
      updatedAt: createdAt,
    });
  }

  const gapData: GapData = {
    area: 'Non-Functional & Edge Cases',
    gapType: 'inferred_suggestion',
    title: 'Concurrency & Failure Recovery Thresholds',
    description: 'Target concurrent user load and failure/retry handling rules should be confirmed explicitly.',
    impact: 'Leaves scalability sizing and error recovery ambiguous during implementation.',
    suggestion: 'Define peak concurrent user targets, timeout limits, and retry/cancellation policies.',
  };

  extracted.push({
    id: makeId('item'),
    transcriptId,
    projectId,
    userId,
    itemType: 'gap',
    displayCode: 'GAP-01',
    itemData: gapData,
    sourceLines: lines.length > 0 ? [1] : [],
    reviewStatus: lines.length > 0 ? 'pending' : 'unverified',
    sortOrder: extracted.length,
    createdAt,
    updatedAt: createdAt,
  });

  if (extracted.some((item) => item.itemType === 'requirement')) {
    const firstReq = extracted.find((item) => item.itemType === 'requirement')!;
    const reqData = firstReq.itemData as RequirementData;
    const reqTitle = (reqData.title || reqData.description.slice(0, 64)).toLowerCase();
    const storyData: UserStoryData = {
      story: `As a user, I want ${reqTitle}, so that core workflow expectations are fulfilled.`,
      acceptanceCriteria: [
        `Given an authenticated workspace session, When the workflow executes, Then ${reqData.description}`,
      ],
      relatedRequirementCodes: [firstReq.displayCode],
    };

    extracted.push({
      id: makeId('item'),
      transcriptId,
      projectId,
      userId,
      itemType: 'user_story',
      displayCode: 'US-01',
      itemData: storyData,
      sourceLines: firstReq.sourceLines,
      reviewStatus: 'pending',
      sortOrder: extracted.length,
      createdAt,
      updatedAt: createdAt,
    });
  }

  const questionData: OpenQuestionData = {
    question: 'Which edge-case policies (concurrency, retries, and conflict resolution) are finalized for launch?',
    ambiguityReason: 'Transcript statements leave operational edge cases open for confirmation.',
    relatedCode: extracted.some((i) => i.itemType === 'conflict') ? 'CONF-01' : 'GAP-01',
  };

  extracted.push({
    id: makeId('item'),
    transcriptId,
    projectId,
    userId,
    itemType: 'open_question',
    displayCode: 'OQ-01',
    itemData: questionData,
    sourceLines: lines.length > 0 ? [1] : [],
    reviewStatus: lines.length > 0 ? 'pending' : 'unverified',
    sortOrder: extracted.length,
    createdAt,
    updatedAt: createdAt,
  });

  let shIndex = 0;
  for (const [speaker, info] of speakerLines.entries()) {
    shIndex += 1;
    const shData: StakeholderData = {
      nameOrRole: speaker,
      statements: info.statements.slice(0, 5),
      relatedRequirements: info.reqCodes,
      conflicts: [],
      interest: 'Stated requirements and scope priorities captured in transcript.',
      influence: 'medium',
    };
    extracted.push({
      id: makeId('item'),
      transcriptId,
      projectId,
      userId,
      itemType: 'stakeholder',
      displayCode: `SH-${String(shIndex).padStart(2, '0')}`,
      itemData: shData,
      sourceLines: info.lines,
      reviewStatus: 'pending',
      sortOrder: extracted.length,
      createdAt,
      updatedAt: createdAt,
    });
  }

  return extracted;
}

export function isOfflineDemoMode(): boolean {
  try {
    return import.meta.env.VITE_OFFLINE_DEMO === 'true';
  } catch {
    return false;
  }
}

export async function handleOfflineFallbackRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const body =
    typeof options.body === 'string' && options.body
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};

  if (path === '/health') {
    return {
      status: 'ok',
      aiConfigured: false,
      model: 'local-heuristic-fallback',
      transcribeModel: 'browser-fallback',
    } as T;
  }

  if (path === '/auth/providers') {
    return {
      googleOAuthConfigured: false,
      aiConfigured: false,
    } as T;
  }

  if (path === '/auth/signup' && method === 'POST') {
    const email = sanitizePlainText(String(body.email || ''), 254).toLowerCase();
    const displayName = sanitizePlainText(String(body.displayName || 'ReqLens User'), 80);
    const password = String(body.password || '');
    if (displayName.length < 2) {
      throw new Error('Display name must be at least 2 characters.');
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw new Error('Password must be at least 8 characters and include a letter and a number.');
    }
    if (store.accounts.has(email)) {
      throw new Error('An account with this email address already exists.');
    }
    const createdUser: User = {
      id: makeId('user'),
      uid: makeId('uid'),
      email,
      displayName,
      authProvider: 'email',
    };
    store.accounts.set(email, { user: createdUser, password });
    store.user = createdUser;
    return { user: createdUser, token: makeId('offline_token') } as T;
  }

  if (path === '/auth/login' && method === 'POST') {
    const email = sanitizePlainText(String(body.email || ''), 254).toLowerCase();
    const password = String(body.password || '');
    const account = store.accounts.get(email);
    if (!account || account.password !== password) {
      throw new Error('Invalid email or password.');
    }
    store.user = account.user;
    return { user: account.user, token: makeId('offline_token') } as T;
  }

  if (path === '/auth/session') {
    if (!store.user) {
      return { authenticated: false, user: null, token: null } as T;
    }
    return { authenticated: true, user: store.user, token: makeId('offline_token') } as T;
  }

  if (path === '/auth/me') {
    if (!store.user) {
      throw new Error('Authentication required. Please sign in.');
    }
    return { user: store.user, token: makeId('offline_token') } as T;
  }

  if (path === '/auth/logout' && method === 'POST') {
    store.user = null;
    return { success: true } as T;
  }

  if (path === '/auth/profile' && method === 'PATCH') {
    const user = ensureUser();
    store.user = {
      ...user,
      displayName: sanitizePlainText(String(body.displayName || user.displayName), 80),
    };
    return { user: store.user } as T;
  }

  if (path === '/auth/change-password' && method === 'POST') {
    return { message: 'Password updated for this local session.' } as T;
  }

  if (path === '/auth/forgot-password' && method === 'POST') {
    return { message: 'Offline mode: password reset instructions simulated.' } as T;
  }

  if (path === '/auth/reset-password' && method === 'POST') {
    return { message: 'Password updated. You may now sign in.' } as T;
  }

  if (path === '/dashboard') {
    const projects = store.projects.map(computeProjectStats);
    const totalExtractedItems = store.items.length;
    const pendingReviews = store.items.filter(
      (i) => i.reviewStatus === 'pending' || i.reviewStatus === 'unverified',
    ).length;
    const approvedItems = store.items.filter((i) => i.reviewStatus === 'approved').length;

    const recentActivity: ActivityEvent[] = store.transcripts.slice(0, 8).map((tx) => ({
      id: `act-${tx.id}`,
      kind: 'transcript',
      title: tx.title,
      detail: `${tx.lineCount} lines · ${tx.processingStatus}`,
      timestamp: tx.updatedAt,
      projectId: tx.projectId,
      transcriptId: tx.id,
    }));

    const summary: DashboardSummary = {
      stats: {
        totalProjects: projects.length,
        totalTranscripts: store.transcripts.length,
        totalExtractedItems,
        pendingReviews,
        approvedItems,
      },
      recentProjects: projects.slice(0, 6),
      recentActivity,
    };
    return summary as T;
  }

  if (path === '/projects' && method === 'GET') {
    return { projects: store.projects.map(computeProjectStats) } as T;
  }

  if (path === '/projects' && method === 'POST') {
    const user = ensureUser();
    const ts = nowIso();
    const project: ProjectSummary = {
      id: makeId('proj'),
      userId: user.id,
      name: sanitizePlainText(String(body.name || 'Untitled Project'), 120),
      description: sanitizePlainText(String(body.description || ''), 500),
      createdAt: ts,
      updatedAt: ts,
      transcriptCount: 0,
      completedCount: 0,
      pendingReviewCount: 0,
    };
    store.projects.unshift(project);
    return { project } as T;
  }

  const projectTranscriptsMatch = path.match(/^\/projects\/([^/]+)\/transcripts$/);
  if (projectTranscriptsMatch) {
    const projectId = projectTranscriptsMatch[1];
    const found = store.projects.find((p) => p.id === projectId);
    if (!found) throw new Error('Project not found.');
    const transcripts = store.transcripts
      .filter((t) => t.projectId === projectId)
      .map((t) => ({
        ...t,
        itemCount: store.items.filter((i) => i.transcriptId === t.id).length,
        approvedCount: store.items.filter(
          (i) => i.transcriptId === t.id && i.reviewStatus === 'approved',
        ).length,
      }));
    return { project: computeProjectStats(found), transcripts } as T;
  }

  const projectIdMatch = path.match(/^\/projects\/([^/]+)$/);
  if (projectIdMatch) {
    const projectId = projectIdMatch[1];
    const idx = store.projects.findIndex((p) => p.id === projectId);
    if (idx === -1) throw new Error('Project not found.');
    if (method === 'PATCH') {
      const updated: ProjectSummary = {
        ...store.projects[idx],
        name:
          body.name !== undefined
            ? sanitizePlainText(String(body.name), 120)
            : store.projects[idx].name,
        description:
          body.description !== undefined
            ? sanitizePlainText(String(body.description), 500)
            : store.projects[idx].description,
        updatedAt: nowIso(),
      };
      store.projects[idx] = updated;
      return { project: computeProjectStats(updated) } as T;
    }
    if (method === 'DELETE') {
      const removedTxIds = new Set(
        store.transcripts.filter((t) => t.projectId === projectId).map((t) => t.id),
      );
      store.projects.splice(idx, 1);
      store.transcripts = store.transcripts.filter((t) => t.projectId !== projectId);
      store.items = store.items.filter((i) => !removedTxIds.has(i.transcriptId));
      return { deleted: true } as T;
    }
  }

  if (path === '/transcripts' && method === 'POST') {
    const user = ensureUser();
    const projectId = String(body.projectId || '');
    const title = sanitizePlainText(String(body.title || 'Untitled Transcript'), 160);
    const originalText = sanitizeTranscriptText(String(body.originalText || ''));
    const lines = normalizeTranscriptLines(originalText);
    const ts = nowIso();
    const tx: TranscriptRecord & { originalText: string } = {
      id: makeId('tx'),
      projectId,
      userId: user.id,
      title,
      lineCount: lines.length,
      processingStatus: 'pending',
      errorMessage: null,
      createdAt: ts,
      updatedAt: ts,
      originalText,
    };
    store.transcripts.unshift(tx);
    return { transcript: tx } as T;
  }

  const extractMatch = path.match(/^\/transcripts\/([^/]+)\/extract$/);
  if (extractMatch && method === 'POST') {
    const transcriptId = extractMatch[1];
    const tx = store.transcripts.find((t) => t.id === transcriptId);
    if (!tx) throw new Error('Transcript not found.');
    const lines = normalizeTranscriptLines(tx.originalText);
    const extracted = runHeuristicExtraction(transcriptId, tx.projectId, tx.userId, lines);
    store.items = store.items.filter((i) => i.transcriptId !== transcriptId).concat(extracted);
    tx.processingStatus = 'completed';
    tx.updatedAt = nowIso();
    return { transcript: tx, items: extracted, lines } as T;
  }

  const summaryMatch = path.match(/^\/transcripts\/([^/]+)\/summary$/);
  if (summaryMatch && method === 'POST') {
    const transcriptId = summaryMatch[1];
    const itemsForTx = store.items.filter((i) => i.transcriptId === transcriptId);
    const resp: ExecutiveSummaryResponse = {
      summary: {
        executiveSummary: `Extracted ${itemsForTx.length} structured engineering artifacts in local fallback mode.`,
        readinessAssessment: `${itemsForTx.filter((i) => i.reviewStatus === 'approved').length} items approved; review open conflicts and gaps before export.`,
        keyRisks: ['Connect the ReqLens backend server with GEMINI_API_KEY for deep LLM synthesis.'],
        recommendedNextSteps: ['Resolve pending conflicts and approve verified requirements.'],
      },
      model: 'local-heuristic-fallback',
    };
    return resp as T;
  }

  const txDetailMatch = path.match(/^\/transcripts\/([^/]+)$/);
  if (txDetailMatch && method === 'GET') {
    const transcriptId = txDetailMatch[1];
    const tx = store.transcripts.find((t) => t.id === transcriptId);
    if (!tx) throw new Error('Transcript not found.');
    const project = store.projects.find((p) => p.id === tx.projectId);
    if (!project) throw new Error('Project not found.');
    const lines = normalizeTranscriptLines(tx.originalText);
    const items = store.items.filter((i) => i.transcriptId === transcriptId);
    const detail: TranscriptDetailResponse = {
      project: computeProjectStats(project),
      transcript: tx,
      lines,
      items,
    };
    return detail as T;
  }

  const itemMatch = path.match(/^\/items\/([^/]+)$/);
  if (itemMatch && method === 'PATCH') {
    const itemId = itemMatch[1];
    const idx = store.items.findIndex((i) => i.id === itemId);
    if (idx === -1) throw new Error('Item not found.');
    const cur = store.items[idx];
    const updated: ExtractedItemRecord = {
      ...cur,
      reviewStatus: (body.reviewStatus as ReviewStatus | undefined) ?? cur.reviewStatus,
      sourceLines: Array.isArray(body.sourceLines)
        ? (body.sourceLines as number[])
        : cur.sourceLines,
      itemData: body.itemData
        ? ({ ...cur.itemData, ...(body.itemData as Record<string, unknown>) } as ExtractedItemRecord['itemData'])
        : cur.itemData,
      updatedAt: nowIso(),
    };
    store.items[idx] = updated;
    return { item: updated } as T;
  }

  if (path === '/keys' && method === 'GET') {
    return { keys: store.apiKeys } as T;
  }

  if (path === '/keys' && method === 'POST') {
    const name = sanitizePlainText(String(body.name || 'API Key'), 60);
    const suffix = Math.random().toString(16).slice(2, 6).padEnd(4, '0');
    const secretKey = `rql_live_${Math.random().toString(16).slice(2).padEnd(32, 'a')}${suffix}`;
    const apiKey: ApiKeySummary = {
      id: makeId('key'),
      name,
      keyPrefix: maskApiKey(secretKey),
      lastUsedAt: null,
      createdAt: nowIso(),
    };
    store.apiKeys.unshift(apiKey);
    return { apiKey, secretKey } as T;
  }

  const keyDelMatch = path.match(/^\/keys\/([^/]+)$/);
  if (keyDelMatch && method === 'DELETE') {
    store.apiKeys = store.apiKeys.filter((k) => k.id !== keyDelMatch[1]);
    return { deleted: true } as T;
  }

  if (path === '/webhooks' && method === 'GET') {
    return { webhooks: store.webhooks } as T;
  }

  if (path === '/webhooks' && method === 'POST') {
    const name = sanitizePlainText(String(body.name || 'Webhook'), 60);
    const targetUrl = String(body.targetUrl || '').trim();
    const urlCheck = validateHttpsWebhookUrl(targetUrl);
    if (!urlCheck.valid) {
      throw new Error(urlCheck.reason || 'Invalid HTTPS webhook URL.');
    }
    const headerName = sanitizeHeaderName(String(body.headerName || 'X-ReqLens-Token'));
    const secretRaw = String(body.secret || '').trim();
    const webhook: WebhookSummary = {
      id: makeId('wh'),
      name,
      targetUrl,
      headerName,
      secretHint: secretRaw ? `${secretRaw.slice(0, 2)}•••${secretRaw.slice(-2)}` : '',
      lastTriggeredAt: null,
      createdAt: nowIso(),
    };
    store.webhooks.unshift(webhook);
    return { webhook } as T;
  }

  const webhookDelMatch = path.match(/^\/webhooks\/([^/]+)$/);
  if (webhookDelMatch && method === 'DELETE') {
    store.webhooks = store.webhooks.filter((w) => w.id !== webhookDelMatch[1]);
    return { deleted: true } as T;
  }

  const webhookDispatchMatch = path.match(/^\/webhooks\/([^/]+)\/dispatch$/);
  if (webhookDispatchMatch && method === 'POST') {
    const txId = String(body.transcriptId || '');
    const count = store.items.filter((i) => i.transcriptId === txId).length;
    return { delivered: true, upstreamStatus: 200, itemCount: count } as T;
  }

  if (path === '/agent/ask' && method === 'POST') {
    const question = sanitizePlainText(String(body.question || ''), 4000);
    const documentTitle = sanitizePlainText(String(body.documentTitle || 'General AI Workspace'), 180);
    const rawLines = Array.isArray(body.lines) ? (body.lines as NumberedLine[]) : [];
    const responseMode = String(body.responseMode || 'auto');
    const includeMindmap =
      Boolean(body.includeMindmap) ||
      responseMode === 'mindmap' ||
      /mindmap|diagram/i.test(question);
    const includeChart =
      responseMode === 'chart' || /chart|graph|breakdown/i.test(question);
    const includeImage =
      responseMode === 'image' || /\b(image|pic|picture|illustration|poster|visual|infographic)\b/i.test(question);
    const includeTable =
      responseMode === 'table' || /table|compare|comparison|matrix/i.test(question);

    const tokens = question
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3);

    const scored = rawLines
      .map((line) => {
        const lower = line.text.toLowerCase();
        const score = tokens.reduce((acc, tok) => (lower.includes(tok) ? acc + 1 : acc), 0);
        return { line, score };
      })
      .sort((a, b) => b.score - a.score);

    const topMatched = (scored[0]?.score ?? 0) > 0
      ? scored.filter((s) => s.score > 0).slice(0, 5).map((s) => s.line)
      : rawLines.slice(0, 4);

    const citations = topMatched.map((line) => ({
      line: line.lineNumber,
      quote: line.text.slice(0, 110),
      sourceLineText: line.text,
      verified: true,
    }));

    const gapsFlagged: Array<{ code: string; detail: string }> = [];
    const openQuestionsFlagged: Array<{ code: string; detail: string }> = [];
    if (rawLines.length > 0 && (scored[0]?.score ?? 0) === 0 && tokens.length > 0) {
      gapsFlagged.push({
        code: 'GAP-01',
        detail: `No explicit match for "${question.slice(0, 80)}" was found in "${documentTitle}".`,
      });
      openQuestionsFlagged.push({
        code: 'OQ-01',
        detail: `Confirm with stakeholders whether "${question.slice(0, 80)}" is in scope for "${documentTitle}".`,
      });
    }

    let answerText: string;
    if (rawLines.length === 0) {
      answerText = includeTable
        ? [
            `### Structured Comparison — ${question.slice(0, 72)}`,
            '',
            '| Component | Role | Key Practice |',
            '| --- | --- | --- |',
            '| Client Workspace | React 19 UI + Voice/PDF | IndexedDB persistence & clean rendering |',
            '| API Layer | Express REST + Zod | Rate limiting, auth guard & validation |',
            '| AI Engine | Free-tier Gemini 4 | Grounded reasoning & structured outputs |',
          ].join('\n')
        : [
            `### Workspace Assistant Preview (${documentTitle})`,
            `Prepared response for: **${question}**`,
            '- Running in offline preview mode; connect your backend with `GEMINI_API_KEY` for live Gemini 4 AI synthesis.',
            '- You can still attach PDF/JSON files, customize training rules, and export generated visuals as PNG/SVG.',
          ].join('\n');
    } else if (includeTable && citations.length > 0) {
      answerText = [
        `### Structured Summary Table — ${documentTitle}`,
        '',
        '| Line | Verified Source Statement |',
        '| --- | --- |',
        ...citations.map(
          (c) => `| L${c.line} | ${(c.sourceLineText || c.quote).replace(/\|/g, '/')} |`,
        ),
      ].join('\n');
    } else if (citations.length > 0) {
      answerText = [
        `### Grounded Summary from ${documentTitle}`,
        ...citations.map((c) => `- **[L${c.line}]** ${c.sourceLineText}`),
      ].join('\n');
    } else {
      answerText = `No matching source lines were found in **${documentTitle}**.`;
    }

    const mindmapNodes = includeMindmap
      ? [
          {
            id: 'root',
            label: (rawLines.length > 0 ? documentTitle : question).slice(0, 44),
            category: 'root' as const,
            sourceLines: citations.map((c) => c.line).slice(0, 4),
          },
          ...(topMatched.length > 0
            ? topMatched.map((line, idx) => ({
                id: `n_${idx + 1}`,
                label: line.text.slice(0, 48),
                category: 'topic' as const,
                sourceLines: [line.lineNumber],
              }))
            : [
                { id: 'n_1', label: 'Core Requirements', category: 'requirement' as const, sourceLines: [] },
                { id: 'n_2', label: 'Architecture & Security', category: 'topic' as const, sourceLines: [] },
                { id: 'n_3', label: 'Verification & Testing', category: 'gap' as const, sourceLines: [] },
              ]),
        ]
      : [];

    const visualChart = includeChart
      ? {
          title: `${documentTitle} — Visual Breakdown`,
          chartType: 'bar' as const,
          items: [
            {
              label: 'Source Lines Loaded',
              value: rawLines.length,
              unit: 'lines',
              sourceLines: rawLines.slice(0, 3).map((l) => l.lineNumber),
            },
            {
              label: 'Matched Citations',
              value: citations.length,
              unit: 'lines',
              sourceLines: citations.map((c) => c.line),
            },
            {
              label: 'Flagged Gaps',
              value: gapsFlagged.length,
              unit: 'gaps',
              sourceLines: [],
            },
          ],
        }
      : undefined;

    const visualScene = includeImage
      ? {
          title: `${documentTitle} — Visual Blueprint`,
          caption: question.slice(0, 110),
          background: '#0E1422',
          accentColor: '#38BDF8',
          elements: [
            {
              kind: 'card' as const,
              x: 44,
              y: 120,
              w: 200,
              h: 96,
              fill: '#172138',
              stroke: '#6366F1',
              strokeWidth: 2,
              label: '1. Input & Context',
              sublabel: rawLines.length > 0 ? `${rawLines.length} L-lines indexed` : 'User Prompt & Rules',
              sourceLines: citations.slice(0, 2).map((c) => c.line),
            },
            {
              kind: 'line' as const,
              x: 248,
              y: 168,
              w: 0,
              h: 0,
              x2: 296,
              y2: 168,
              stroke: '#38BDF8',
              strokeWidth: 2.5,
              sourceLines: [],
            },
            {
              kind: 'card' as const,
              x: 300,
              y: 120,
              w: 200,
              h: 96,
              fill: '#172138',
              stroke: '#38BDF8',
              strokeWidth: 2,
              label: '2. ReqLens AI Agent',
              sublabel: 'Proof Grounding & Reasoning',
              sourceLines: [],
            },
            {
              kind: 'line' as const,
              x: 504,
              y: 168,
              w: 0,
              h: 0,
              x2: 552,
              y2: 168,
              stroke: '#10B981',
              strokeWidth: 2.5,
              sourceLines: [],
            },
            {
              kind: 'card' as const,
              x: 556,
              y: 120,
              w: 200,
              h: 96,
              fill: '#172138',
              stroke: '#10B981',
              strokeWidth: 2,
              label: '3. Structured Output',
              sublabel: 'Tables, Mindmaps & PNG Visuals',
              sourceLines: [],
            },
            {
              kind: 'badge' as const,
              x: 44,
              y: 268,
              w: 196,
              h: 34,
              fill: '#1A2544',
              stroke: '#818CF8',
              label: 'Verified Accuracy',
              sourceLines: [],
            },
          ],
        }
      : undefined;

    const resp: AskAgentResponse = {
      model: 'local-grounded-fallback',
      answer: answerText,
      citations,
      gapsFlagged,
      openQuestionsFlagged,
      mindmap: includeMindmap
        ? {
            title: `${documentTitle} — Grounded Map`,
            nodes: mindmapNodes,
            edges: mindmapNodes.slice(1).map((n) => ({ from: 'root', to: n.id, label: 'links' })),
            mermaid: [
              'flowchart LR',
              ...mindmapNodes.map((n) => `  ${n.id}["${n.label.replace(/"/g, "'")}"]`),
              ...mindmapNodes.slice(1).map((n) => `  root --> ${n.id}`),
            ].join('\n'),
          }
        : undefined,
      visualChart,
      visualScene,
    };

    return resp as T;
  }

  throw new Error(`Offline fallback does not support ${method} ${path}.`);
}

export function buildOfflineJsonBlob(transcriptId: string): { blob: Blob; filename: string } {
  const tx = store.transcripts.find((t) => t.id === transcriptId);
  const items = store.items.filter((i) => i.transcriptId === transcriptId);
  const payload = JSON.stringify({ transcript: tx, items }, null, 2);
  return {
    blob: new Blob([payload], { type: 'application/json' }),
    filename: `${(tx?.title || 'ReqLens_Specification').replace(/[^A-Za-z0-9_-]+/g, '_')}.json`,
  };
}
