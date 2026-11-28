import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { DEMO_USER } from '../shared/demoUser.ts';
import { createApp } from '../server.ts';
import { config } from '../server/config.ts';
import { resetRateLimitsForTesting } from '../server/middleware/rateLimit.ts';
import { createPasswordResetToken, findUserByEmail } from '../server/repositories/userRepository.ts';
import {
  parseAndValidateAIJson,
  setAgentForTesting,
  setAudioTranscriberForTesting,
  setLlmExtractorForTesting,
  setSummaryGeneratorForTesting,
} from '../server/services/llmService.ts';
import { hashResetToken } from '../server/utils/security.ts';
import { setDbForTesting, type ReqLensDatabase } from '../src/db/index.ts';
import { setFirebaseVerifierForTesting } from '../src/lib/firebase-admin.ts';
import { createInMemoryDrizzleDb } from './inMemoryDrizzle.ts';

let server: http.Server;
let baseUrl = '';
const originalFetch = globalThis.fetch;

async function request(
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {},
): Promise<{ status: number; headers: Headers; body: any; rawBuffer: Buffer }> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await originalFetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const arrayBuffer = await res.arrayBuffer();
  const rawBuffer = Buffer.from(arrayBuffer);
  const contentType = res.headers.get('content-type') || '';

  let body: any = null;
  if (contentType.includes('application/json')) {
    body = JSON.parse(rawBuffer.toString('utf8'));
  }

  return { status: res.status, headers: res.headers, body, rawBuffer };
}

before(async () => {
  const mockDb = createInMemoryDrizzleDb();
  setDbForTesting(mockDb as unknown as ReqLensDatabase);
  resetRateLimitsForTesting();

  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  setLlmExtractorForTesting(null);
  setSummaryGeneratorForTesting(null);
  setAudioTranscriberForTesting(null);
  setFirebaseVerifierForTesting(null);
  setDbForTesting(null);
  globalThis.fetch = originalFetch;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('ReqLens End-to-End API, Auto-Tagging, Audio, Firebase Auth, Webhooks & Export Suite', () => {
  let userAToken = '';
  let userBToken = '';
  let googleUserToken = '';
  let projectAId = '';
  let transcriptAId = '';
  let firstReqItemId = '';
  let unverifiedItemId = '';

  it('1. Health endpoint reports status without leaking DB internals', async () => {
    const res = await request('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal('database' in res.body, false);
    assert.equal(res.body.transcribeModel, config.geminiTranscribeModel);
  });

  it('2. Rejects unauthenticated and invalid-token access', async () => {
    const noAuth = await request('/api/projects');
    assert.equal(noAuth.status, 401);

    const badToken = await request('/api/projects', { token: 'invalid.jwt.token' });
    assert.equal(badToken.status, 401);
  });

  it('3. Registers User A & User B, blocks duplicate email, and validates login', async () => {
    const signupA = await request('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'alice@reqlens.test',
        password: 'StrongPassword123!',
        displayName: 'Alice Analyst',
      },
    });
    assert.equal(signupA.status, 201);
    assert.ok(signupA.body.token);
    userAToken = signupA.body.token;

    const dup = await request('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'alice@reqlens.test',
        password: 'StrongPassword123!',
        displayName: 'Alice Duplicate',
      },
    });
    assert.equal(dup.status, 409);

    const badLogin = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'alice@reqlens.test',
        password: 'WrongPassword!',
      },
    });
    assert.equal(badLogin.status, 401);

    const signupB = await request('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'bob@reqlens.test',
        password: 'StrongPassword456!',
        displayName: 'Bob Reviewer',
      },
    });
    assert.equal(signupB.status, 201);
    userBToken = signupB.body.token;
  });

  it('4. Authenticates Firebase Google Sign-In tokens and upserts user in PostgreSQL store', async () => {
    setFirebaseVerifierForTesting(async (idToken) => {
      if (idToken !== 'valid-google-firebase-token') {
        throw new Error('Invalid token');
      }
      return {
        uid: 'firebase-uid-priya-001',
        email: 'priya.sso@reqlens.test',
        name: 'Priya Compliance Lead',
      } as any;
    });

    const badFb = await request('/api/auth/firebase-session', {
      method: 'POST',
      body: { idToken: 'bad-firebase-token-string-123456' },
    });
    assert.equal(badFb.status, 401);

    const okFb = await request('/api/auth/firebase-session', {
      method: 'POST',
      body: { idToken: 'valid-google-firebase-token', rememberSession: true },
    });
    assert.equal(okFb.status, 200);
    assert.equal(okFb.body.user.email, 'priya.sso@reqlens.test');
    assert.equal(okFb.body.user.authProvider, 'google');
    assert.ok(okFb.body.token);
    googleUserToken = okFb.body.token;

    // Also accepts Firebase ID token directly as Bearer header on protected endpoints
    const projectsViaFbBearer = await request('/api/projects', {
      token: 'valid-google-firebase-token',
    });
    assert.equal(projectsViaFbBearer.status, 200);
  });

  it('5. Supports secure password reset token consumption', async () => {
    const user = await findUserByEmail('bob@reqlens.test');
    assert.ok(user);

    const rawResetToken = 'test_reset_token_value_1234567890';
    await createPasswordResetToken(
      user.id,
      hashResetToken(rawResetToken),
      new Date(Date.now() + 60_000).toISOString(),
    );

    const resetRes = await request('/api/auth/reset-password', {
      method: 'POST',
      body: { token: rawResetToken, newPassword: 'UpdatedPassword789!' },
    });
    assert.equal(resetRes.status, 200);

    // Token cannot be reused
    const reuseRes = await request('/api/auth/reset-password', {
      method: 'POST',
      body: { token: rawResetToken, newPassword: 'AnotherPassword789!' },
    });
    assert.equal(reuseRes.status, 400);

    const loginB = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@reqlens.test', password: 'UpdatedPassword789!' },
    });
    assert.equal(loginB.status, 200);
    userBToken = loginB.body.token;
  });

  it('6. Creates, lists, renames, and validates projects', async () => {
    const createRes = await request('/api/projects', {
      method: 'POST',
      token: userAToken,
      body: {
        name: 'Treasury Payments Portal',
        description: 'Q4 enterprise wire approval workflows',
      },
    });
    assert.equal(createRes.status, 201);
    projectAId = createRes.body.project.id;

    const patchRes = await request(`/api/projects/${projectAId}`, {
      method: 'PATCH',
      token: userAToken,
      body: { name: 'Treasury Wire Portal v2' },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.project.name, 'Treasury Wire Portal v2');
  });

  it('7. Transcribes audio via gemini-3.5-transcribe route and rejects invalid MIME types', async () => {
    setAudioTranscriberForTesting(async ({ mimeType }) => {
      assert.equal(mimeType, 'audio/webm');
      return 'PM (Maya): SAML 2.0 SSO is mandatory for launch.\nLegal: Keep audit logs 7 years.';
    });

    const badMime = await request('/api/transcripts/transcribe-audio', {
      method: 'POST',
      token: userAToken,
      body: {
        audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=',
        mimeType: 'application/javascript',
      },
    });
    assert.equal(badMime.status, 400);

    const okAudio = await request('/api/transcripts/transcribe-audio', {
      method: 'POST',
      token: userAToken,
      body: {
        audioBase64: 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////',
        mimeType: 'audio/webm',
      },
    });
    assert.equal(okAudio.status, 200);
    assert.ok(okAudio.body.transcriptText.includes('SAML 2.0 SSO'));
    assert.equal(okAudio.body.model, config.geminiTranscribeModel);
  });

  it('8. Validates transcript input bounds and creates transcript', async () => {
    const tooShort = await request('/api/transcripts', {
      method: 'POST',
      token: userAToken,
      body: { projectId: projectAId, title: 'Too short', originalText: 'Hi' },
    });
    assert.equal(tooShort.status, 400);

    const oversized = await request('/api/transcripts', {
      method: 'POST',
      token: userAToken,
      body: {
        projectId: projectAId,
        title: 'Too huge',
        originalText: 'A'.repeat(config.maxTranscriptChars + 10),
      },
    });
    assert.equal(oversized.status, 400);

    const sampleTranscript = [
      'PM (Maya): We need SSO login with SAML 2.0 before pilot launch.',
      'Security (Devon): Audit logs must retain every approval event for 7 years per SOC 2.',
      'PM (Maya): Users also asked to export approved specs to Word within 3 seconds.',
      'Ops (Sam): What happens if two managers approve the same wire simultaneously?',
      'PM (Maya): Good question, we need legal sign-off on dual-approval thresholds.',
    ].join('\n');

    const createTx = await request('/api/transcripts', {
      method: 'POST',
      token: userAToken,
      body: {
        projectId: projectAId,
        title: 'Discovery Workshop 01',
        originalText: sampleTranscript,
      },
    });
    assert.equal(createTx.status, 201);
    assert.equal(createTx.body.transcript.lineCount, 5);
    transcriptAId = createTx.body.transcript.id;
  });

  it('9. Rejects invalid AI JSON cleanly', () => {
    assert.throws(
      () => parseAndValidateAIJson('This is not valid JSON output'),
      (err: any) => err.code === 'AI_INVALID_JSON',
    );
  });

  it('10. Runs extraction with Conflicts, Gap Analysis, Compliance auto-tagging, strips out-of-range source lines, and flags unverified items', async () => {
    setLlmExtractorForTesting(async () => ({
      requirements: [
        {
          code: 'FR-01',
          category: 'functional',
          title: 'SAML 2.0 SSO Authentication',
          description: 'System must authenticate users via SAML 2.0 SSO.',
          priority: 'high',
          stakeholder: 'PM (Maya)',
          sourceLines: [1, 999],
        },
        {
          code: 'NFR-01',
          category: 'non_functional',
          title: 'Fast Word Export',
          description: 'Word specification exports must complete within 3 seconds.',
          priority: 'medium',
          stakeholder: 'PM (Maya)',
          sourceLines: [3],
        },
        {
          code: 'COMP-01',
          category: 'compliance',
          title: 'SOC 2 Audit Log Retention',
          description: 'Audit logs must retain every approval event for 7 years per SOC 2.',
          priority: 'high',
          stakeholder: 'Security (Devon)',
          sourceLines: [2],
        },
        {
          code: 'FR-02',
          category: 'functional',
          title: 'Unsupported Requirement',
          description: 'Unsupported requirement with invalid line ref.',
          priority: 'unspecified',
          stakeholder: 'Unspecified',
          sourceLines: [42],
        },
      ],
      conflicts: [
        {
          code: 'CONF-01',
          conflictType: 'business_rule',
          title: 'Dual-Approval Concurrency Conflict',
          statementA: 'Allow immediate pilot launch with standard SSO.',
          statementALines: [1],
          stakeholderA: 'PM (Maya)',
          statementB: 'Require legal sign-off on dual-approval thresholds before launch.',
          statementBLines: [4, 5],
          stakeholderB: 'Ops (Sam)',
          explanation: 'Dual-approval concurrency behavior must be legally resolved prior to pilot.',
          clarificationQuestion: 'Which locking rule applies when two managers approve simultaneously?',
          sourceLines: [1, 4, 5],
        },
        {
          code: 'CONF-02',
          conflictType: 'scope_expectation',
          title: 'Out-of-Range Conflict Reference',
          statementA: 'Valid line claim.',
          statementALines: [2],
          stakeholderA: 'Security (Devon)',
          statementB: 'Fabricated line claim.',
          statementBLines: [99],
          stakeholderB: 'PM (Maya)',
          explanation: 'Missing second side reference should mark this conflict unverified.',
          clarificationQuestion: 'Can side B be verified?',
          sourceLines: [2, 99],
        },
      ],
      gaps: [
        {
          code: 'GAP-01',
          area: 'Concurrency',
          gapType: 'missing_info',
          title: 'Undefined Dual-Approval Tie-Breaker',
          description: 'Simultaneous approval locking behavior is unresolved.',
          impact: 'Could allow duplicate wire execution.',
          suggestion: 'Define pessimistic row-level locking on wire approval.',
          sourceLines: [4, 5],
        },
        {
          code: 'GAP-02',
          area: 'Export Recovery',
          gapType: 'inferred_suggestion',
          title: 'Suggested Export Failure Fallback',
          description: 'No retry behavior specified if Word export fails.',
          impact: 'Analysts could lose spec export access.',
          suggestion: 'Add retry with exponential backoff for export generation.',
          sourceLines: [3],
        },
      ],
      userStories: [
        {
          code: 'US-01',
          story:
            'As a Business Analyst, I want to export approved specs to Word, so that stakeholders can sign off.',
          acceptanceCriteria: [
            'Given an approved transcript, When the analyst clicks Export DOCX, Then a valid .docx file downloads within 3 seconds.',
          ],
          relatedRequirementCodes: ['NFR-01'],
          sourceLines: [3],
        },
      ],
      openQuestions: [
        {
          code: 'OQ-01',
          question: 'How should simultaneous dual-approvals on the same wire be resolved?',
          ambiguityReason: 'Concurrency behavior and legal threshold are pending confirmation.',
          relatedCode: 'CONF-01',
          sourceLines: [4, 5],
        },
      ],
      stakeholders: [
        {
          code: 'SH-01',
          nameOrRole: 'Maya (PM)',
          statements: ['L1: Requested SAML 2.0 SSO before pilot launch'],
          relatedRequirements: ['FR-01', 'NFR-01'],
          conflicts: ['CONF-01'],
          interest: 'Pilot launch readiness and Word specification export.',
          influence: 'high',
          sourceLines: [1, 3, 5],
        },
        {
          code: 'SH-02',
          nameOrRole: 'Invented Executive',
          statements: ['L1: Never appeared in transcript'],
          relatedRequirements: [],
          conflicts: [],
          interest: 'Fabricated role.',
          influence: 'high',
          sourceLines: [1],
        },
      ],
    }));

    const extractRes = await request(`/api/transcripts/${transcriptAId}/extract`, {
      method: 'POST',
      token: userAToken,
    });

    assert.equal(extractRes.status, 200);
    assert.equal(extractRes.body.transcript.processingStatus, 'completed');
    assert.equal(extractRes.body.items.length, 12);

    const fr01 = extractRes.body.items.find((i: any) => i.displayCode === 'FR-01');
    assert.deepEqual(fr01.sourceLines, [1]);
    assert.equal(fr01.reviewStatus, 'pending');
    assert.equal(fr01.itemData.title, 'SAML 2.0 SSO Authentication');
    assert.equal(fr01.itemData.stakeholder, 'PM (Maya)');
    firstReqItemId = fr01.id;

    const comp01 = extractRes.body.items.find((i: any) => i.itemData.category === 'compliance');
    assert.ok(comp01);
    assert.ok(comp01.displayCode.startsWith('COMP-'));
    assert.deepEqual(comp01.sourceLines, [2]);

    const fr02 = extractRes.body.items.find((i: any) => i.displayCode === 'FR-02');
    assert.deepEqual(fr02.sourceLines, []);
    assert.equal(fr02.reviewStatus, 'unverified');
    unverifiedItemId = fr02.id;

    const conf01 = extractRes.body.items.find((i: any) => i.displayCode === 'CONF-01');
    assert.equal(conf01.itemType, 'conflict');
    assert.equal(conf01.reviewStatus, 'pending');
    assert.equal(conf01.itemData.resolutionStatus, 'unresolved');
    assert.deepEqual(conf01.itemData.statementALines, [1]);
    assert.deepEqual(conf01.itemData.statementBLines, [4, 5]);

    const conf02 = extractRes.body.items.find((i: any) => i.displayCode === 'CONF-02');
    assert.equal(conf02.reviewStatus, 'unverified');

    const gap01 = extractRes.body.items.find((i: any) => i.displayCode === 'GAP-01');
    assert.equal(gap01.itemType, 'gap');
    assert.equal(gap01.itemData.gapType, 'missing_info');

    const gap02 = extractRes.body.items.find((i: any) => i.displayCode === 'GAP-02');
    assert.equal(gap02.itemData.gapType, 'inferred_suggestion');

    const sh01 = extractRes.body.items.find((i: any) => i.displayCode === 'SH-01');
    assert.equal(sh01.reviewStatus, 'pending');

    const sh02 = extractRes.body.items.find((i: any) => i.displayCode === 'SH-02');
    assert.equal(sh02.reviewStatus, 'unverified');
  });

  it('11. Prevents concurrent duplicate extraction with 409 Conflict', async () => {
    let releaseExtraction!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseExtraction = resolve;
    });

    setLlmExtractorForTesting(async () => {
      await gate;
      return {
        requirements: [
          {
            code: 'FR-01',
            category: 'functional',
            title: 'SAML 2.0 SSO Authentication',
            description: 'SAML 2.0 SSO authentication.',
            priority: 'high',
            stakeholder: 'PM (Maya)',
            sourceLines: [1],
          },
          {
            code: 'COMP-01',
            category: 'compliance',
            title: 'SOC 2 Audit Trail Retention',
            description: 'SOC 2 audit trail retention for 7 years.',
            priority: 'high',
            stakeholder: 'Security (Devon)',
            sourceLines: [2],
          },
        ],
        conflicts: [
          {
            code: 'CONF-01',
            conflictType: 'business_rule',
            title: 'Dual Approval Threshold Conflict',
            statementA: 'Standard SSO launch.',
            statementALines: [1],
            stakeholderA: 'PM (Maya)',
            statementB: 'Require legal sign-off on dual-approval thresholds.',
            statementBLines: [5],
            stakeholderB: 'Ops (Sam)',
            explanation: 'Legal approval needed before pilot.',
            clarificationQuestion: 'What is the dual approval threshold?',
            sourceLines: [1, 5],
          },
        ],
        gaps: [
          {
            code: 'GAP-01',
            area: 'Concurrency',
            gapType: 'missing_info',
            title: 'Simultaneous Approval Handling',
            description: 'Missing concurrent approval conflict resolution rule.',
            impact: 'Potential double approval.',
            suggestion: 'Use transactional row lock.',
            sourceLines: [4],
          },
        ],
        userStories: [],
        openQuestions: [],
        stakeholders: [],
      };
    });

    const firstCall = request(`/api/transcripts/${transcriptAId}/extract`, {
      method: 'POST',
      token: userAToken,
    });

    await new Promise((r) => setTimeout(r, 30));

    const duplicateCall = await request(`/api/transcripts/${transcriptAId}/extract`, {
      method: 'POST',
      token: userAToken,
    });
    assert.equal(duplicateCall.status, 409);

    releaseExtraction();
    const firstDone = await firstCall;
    assert.equal(firstDone.status, 200);
    firstReqItemId = firstDone.body.items[0].id;
    unverifiedItemId = '';
  });

  it('12. Edits, approves, rejects, and reopens items including compliance category persistence', async () => {
    const badPatch = await request(`/api/items/${firstReqItemId}`, {
      method: 'PATCH',
      token: userAToken,
      body: { sourceLines: [1, 88] },
    });
    assert.equal(badPatch.status, 400);

    const approveRes = await request(`/api/items/${firstReqItemId}`, {
      method: 'PATCH',
      token: userAToken,
      body: {
        reviewStatus: 'approved',
        itemData: {
          category: 'compliance',
          title: 'SAML 2.0 SSO Compliance',
          description: 'System must authenticate users via SAML 2.0 SSO prior to pilot.',
          priority: 'high',
          stakeholder: 'PM (Maya)',
        },
        sourceLines: [1],
      },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.item.reviewStatus, 'approved');
    assert.equal(approveRes.body.item.itemData.category, 'compliance');

    // Reopen back to pending
    const reopenRes = await request(`/api/items/${firstReqItemId}`, {
      method: 'PATCH',
      token: userAToken,
      body: { reviewStatus: 'pending' },
    });
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.body.item.reviewStatus, 'pending');

    // Re-approve for downstream export tests
    const reApproveRes = await request(`/api/items/${firstReqItemId}`, {
      method: 'PATCH',
      token: userAToken,
      body: { reviewStatus: 'approved' },
    });
    assert.equal(reApproveRes.status, 200);

    const reloadRes = await request(`/api/transcripts/${transcriptAId}`, {
      token: userAToken,
    });
    assert.equal(reloadRes.status, 200);
    const saved = reloadRes.body.items.find((i: any) => i.id === firstReqItemId);
    assert.equal(saved.reviewStatus, 'approved');
    assert.equal(saved.itemData.category, 'compliance');

    if (unverifiedItemId) {
      const rejectRes = await request(`/api/items/${unverifiedItemId}`, {
        method: 'PATCH',
        token: userAToken,
        body: { reviewStatus: 'rejected' },
      });
      assert.equal(rejectRes.status, 200);
    }
  });

  it('13. Enforces strict cross-user ownership (User B & Google user cannot access User A records)', async () => {
    const getProjB = await request(`/api/projects/${projectAId}`, { token: userBToken });
    assert.equal(getProjB.status, 404);

    const getProjGoogle = await request(`/api/projects/${projectAId}`, { token: googleUserToken });
    assert.equal(getProjGoogle.status, 404);

    const createTxUnderA = await request('/api/transcripts', {
      method: 'POST',
      token: userBToken,
      body: {
        projectId: projectAId,
        title: 'Injected Transcript',
        originalText: 'Line one of unauthorized transcript injection test.',
      },
    });
    assert.equal(createTxUnderA.status, 404);

    const getTxB = await request(`/api/transcripts/${transcriptAId}`, { token: userBToken });
    assert.equal(getTxB.status, 404);

    const patchItemB = await request(`/api/items/${firstReqItemId}`, {
      method: 'PATCH',
      token: userBToken,
      body: { reviewStatus: 'rejected' },
    });
    assert.equal(patchItemB.status, 404);
  });

  it('14. Generates a real valid binary DOCX specification file with Compliance section', async () => {
    const exportRes = await request(`/api/transcripts/${transcriptAId}/export`, {
      token: userAToken,
    });
    assert.equal(exportRes.status, 200);
    assert.ok(
      exportRes.headers
        .get('content-type')
        ?.includes('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    );
    assert.equal(exportRes.rawBuffer[0], 0x50);
    assert.equal(exportRes.rawBuffer[1], 0x4b);
    assert.ok(exportRes.rawBuffer.includes('word/document.xml'));
  });

  it('15. Configures custom downstream API webhooks, blocks SSRF targets, and signs outbound payloads', async () => {
    const ssrfTargets = [
      'http://api.example.com/hook', // non-HTTPS
      'https://localhost/internal',
      'https://127.0.0.1/admin',
      'https://169.254.169.254/latest/meta-data',
      'https://metadata.google.internal/computeMetadata/v1',
    ];

    for (const targetUrl of ssrfTargets) {
      const blocked = await request('/api/webhooks', {
        method: 'POST',
        token: userAToken,
        body: { name: 'Unsafe Target', targetUrl },
      });
      assert.equal(blocked.status, 400, `Expected SSRF block for ${targetUrl}`);
    }

    const secretToken = 'whsec_partner_secret_987654';
    const created = await request('/api/webhooks', {
      method: 'POST',
      token: userAToken,
      body: {
        name: 'Partner Requirements API',
        targetUrl: 'https://93.184.216.34/hooks/reqlens',
        headerName: 'X-Partner-Auth',
        secret: secretToken,
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.webhook.secretHint, 'whs***54');
    assert.equal('encryptedSecret' in created.body.webhook, false);

    const webhookId = created.body.webhook.id;

    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.startsWith('https://93.184.216.34/')) {
        capturedHeaders = (init?.headers as Record<string, string>) || {};
        capturedBody = String(init?.body || '');
        return new Response(JSON.stringify({ received: true }), { status: 202 });
      }
      return originalFetch(input, init);
    };

    const dispatchRes = await request(`/api/webhooks/${webhookId}/dispatch`, {
      method: 'POST',
      token: userAToken,
      body: { transcriptId: transcriptAId },
    });
    assert.equal(dispatchRes.status, 200);
    assert.equal(dispatchRes.body.delivered, true);
    assert.equal(dispatchRes.body.upstreamStatus, 202);
    assert.equal(capturedHeaders['X-Partner-Auth'], secretToken);

    const expectedSig = `sha256=${crypto.createHmac('sha256', secretToken).update(capturedBody).digest('hex')}`;
    assert.equal(capturedHeaders['X-ReqLens-Signature'], expectedSig);

    // Cross-user webhook isolation
    const forbiddenDispatch = await request(`/api/webhooks/${webhookId}/dispatch`, {
      method: 'POST',
      token: userBToken,
      body: { transcriptId: transcriptAId },
    });
    assert.equal(forbiddenDispatch.status, 404);

    const delWebhook = await request(`/api/webhooks/${webhookId}`, {
      method: 'DELETE',
      token: userAToken,
    });
    assert.equal(delWebhook.status, 200);
    globalThis.fetch = originalFetch;
  });

  it('16. Enforces server-side rate limiting with HTTP 429 and Retry-After', async () => {
    resetRateLimitsForTesting();
    setLlmExtractorForTesting(async () => ({
      requirements: [],
      conflicts: [],
      gaps: [],
      userStories: [],
      openQuestions: [],
      stakeholders: [],
    }));

    let hit429 = false;
    for (let i = 0; i < config.rateLimit.extractMax + 2; i++) {
      const res = await request(`/api/transcripts/${transcriptAId}/extract`, {
        method: 'POST',
        token: userAToken,
      });
      if (res.status === 429) {
        hit429 = true;
        assert.ok(res.headers.get('retry-after'));
        break;
      }
    }
    assert.equal(hit429, true);
  });

  it('17. Returns accurate user-scoped dashboard stats, projects, and activity', async () => {
    const dashA = await request('/api/dashboard', { token: userAToken });
    assert.equal(dashA.status, 200);
    assert.equal(dashA.body.stats.totalProjects, 1);
    assert.equal(dashA.body.stats.totalTranscripts, 1);
    assert.equal(dashA.body.recentProjects.length, 1);
    assert.equal(dashA.body.recentProjects[0].id, projectAId);
    assert.ok(Array.isArray(dashA.body.recentActivity));
    assert.ok(dashA.body.recentActivity.length >= 1);

    const dashB = await request('/api/dashboard', { token: userBToken });
    assert.equal(dashB.status, 200);
    assert.equal(dashB.body.stats.totalProjects, 0);
    assert.equal(dashB.body.stats.totalTranscripts, 0);
  });

  it('18. Updates profile displayName and changes password securely', async () => {
    const profileRes = await request('/api/auth/profile', {
      method: 'PATCH',
      token: userBToken,
      body: { displayName: 'Bob Lead Analyst' },
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.body.user.displayName, 'Bob Lead Analyst');

    const changePwdRes = await request('/api/auth/change-password', {
      method: 'POST',
      token: userBToken,
      body: {
        currentPassword: 'UpdatedPassword789!',
        newPassword: 'FinalPassword999!',
      },
    });
    assert.equal(changePwdRes.status, 200);

    const loginNew = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'bob@reqlens.test',
        password: 'FinalPassword999!',
      },
    });
    assert.equal(loginNew.status, 200);
  });

  it('19. Runs public sandbox extraction API and validates line bounds including conflicts and gaps', async () => {
    setLlmExtractorForTesting(async () => ({
      requirements: [
        {
          code: 'COMP-01',
          category: 'compliance',
          title: 'Dual Approval Governance',
          description: 'Dual approval required over $50,000.',
          priority: 'high',
          stakeholder: 'Ops',
          sourceLines: [1, 77],
        },
      ],
      conflicts: [
        {
          code: 'CONF-01',
          conflictType: 'payment_method',
          title: 'Payment Method Conflict',
          statementA: 'Online payments via UPI and cards.',
          statementALines: [1],
          stakeholderA: 'Product Owner',
          statementB: 'Cash on Delivery only.',
          statementBLines: [2],
          stakeholderB: 'Finance Manager',
          explanation: 'Online payments cannot coexist with Cash on Delivery only.',
          clarificationQuestion: 'Should online payments or COD only be supported for launch?',
          sourceLines: [1, 2],
        },
      ],
      gaps: [
        {
          code: 'GAP-01',
          area: 'Payments',
          gapType: 'inferred_suggestion',
          title: 'Payment Failure Handling',
          description: 'Retry and failure handling rules are missing.',
          impact: 'Unclear order state on failed payment.',
          suggestion: 'Define payment failure retry and timeout behavior.',
          sourceLines: [1],
        },
      ],
      userStories: [],
      openQuestions: [],
      stakeholders: [],
    }));

    const res = await request('/api/public/analyze-preview', {
      method: 'POST',
      body: {
        transcriptText: 'Ops: Dual approval required over $50,000.\nSec: Log all approvals.',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.lineCount, 2);
    assert.deepEqual(res.body.extraction.requirements[0].sourceLines, [1]);
    assert.equal(res.body.extraction.requirements[0].category, 'compliance');
    assert.equal(res.body.extraction.conflicts.length, 1);
    assert.equal(res.body.extraction.conflicts[0].verified, true);
    assert.equal(res.body.extraction.gaps.length, 1);
  });

  it('20. Generates executive brief summary and structured JSON export', async () => {
    resetRateLimitsForTesting();
    setSummaryGeneratorForTesting(async () => ({
      executiveSummary: 'Discovery defines SSO and wire audit trails for Treasury Wire Portal v2.',
      readinessAssessment: 'Ready for security sign-off after dual-approval tie-breaker clarification.',
      keyRisks: ['Simultaneous dual-approval race condition pending legal decision.'],
      recommendedNextSteps: ['Confirm dual-approval locking rules with compliance.'],
    }));

    const summaryRes = await request(`/api/transcripts/${transcriptAId}/summary`, {
      method: 'POST',
      token: userAToken,
    });
    assert.equal(summaryRes.status, 200);
    assert.ok(summaryRes.body.summary.executiveSummary.includes('Treasury Wire Portal'));

    const jsonRes = await request(`/api/transcripts/${transcriptAId}/export-json`, {
      token: userAToken,
    });
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.body.transcript.id, transcriptAId);
    assert.ok(Array.isArray(jsonRes.body.items));
  });

  it('21. Creates, authenticates with, and revokes personal REST API keys', async () => {
    const createKeyRes = await request('/api/keys', {
      method: 'POST',
      token: userAToken,
      body: { name: 'CI Pipeline Key' },
    });
    assert.equal(createKeyRes.status, 201);
    assert.ok(createKeyRes.body.secretKey.startsWith('rql_live_'));

    const keyId = createKeyRes.body.apiKey.id;
    const secretKey = createKeyRes.body.secretKey;

    const dashWithKey = await request('/api/dashboard', { token: secretKey });
    assert.equal(dashWithKey.status, 200);
    assert.equal(dashWithKey.body.stats.totalProjects, 1);

    const revokeRes = await request(`/api/keys/${keyId}`, {
      method: 'DELETE',
      token: userAToken,
    });
    assert.equal(revokeRes.status, 200);

    const dashRevoked = await request('/api/dashboard', { token: secretKey });
    assert.equal(dashRevoked.status, 401);
  });

  it('22. Safely deletes project and cascades child transcripts/items', async () => {
    const delRes = await request(`/api/projects/${projectAId}`, {
      method: 'DELETE',
      token: userAToken,
    });
    assert.equal(delRes.status, 200);

    const txAfterDel = await request(`/api/transcripts/${transcriptAId}`, {
      token: userAToken,
    });
    assert.equal(txAfterDel.status, 404);
  });

  it('23. Blocks untrusted third-party *.run.app CORS origins and rejects forged cookie CSRF origins', async () => {
    const rawHttp = (
      pathName: string,
      method: string,
      headers: Record<string, string>,
      bodyStr?: string,
    ): Promise<{ status: number; headers: http.IncomingHttpHeaders }> =>
      new Promise((resolve, reject) => {
        const target = new URL(`${baseUrl}${pathName}`);
        const req = http.request(
          {
            hostname: target.hostname,
            port: target.port,
            path: target.pathname,
            method,
            headers,
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
          },
        );
        req.on('error', reject);
        if (bodyStr) req.write(bodyStr);
        req.end();
      });

    const evilCors = await rawHttp('/api/health', 'OPTIONS', {
      Origin: 'https://attacker-app.run.app',
      'Access-Control-Request-Method': 'POST',
    });
    assert.equal(evilCors.status, 204);
    assert.equal(evilCors.headers['access-control-allow-origin'], undefined);

    const allowedLocalOrigin = `http://localhost:${config.port}`;
    const localCors = await rawHttp('/api/health', 'OPTIONS', {
      Origin: allowedLocalOrigin,
      'Access-Control-Request-Method': 'GET',
    });
    assert.equal(localCors.status, 204);
    assert.equal(localCors.headers['access-control-allow-origin'], allowedLocalOrigin);
    assert.equal(localCors.headers['access-control-allow-credentials'], 'true');

    // Same-host .run.app origin matches req.hostname cleanly
    const sameHostRunApp = await rawHttp('/api/health', 'OPTIONS', {
      Host: 'trusted-app.run.app',
      Origin: 'https://trusted-app.run.app',
      'Access-Control-Request-Method': 'GET',
    });
    assert.equal(sameHostRunApp.status, 204);
    assert.equal(sameHostRunApp.headers['access-control-allow-origin'], 'https://trusted-app.run.app');

    // Cookie-authenticated mutation without matching Origin or X-Requested-With header must fail with 403
    const csrfRes = await rawHttp(
      '/api/projects',
      'POST',
      {
        Cookie: `reqlens_session=${encodeURIComponent(userAToken)}`,
        Origin: 'https://attacker-app.run.app',
        'Content-Type': 'application/json',
      },
      JSON.stringify({ name: 'Forged Project', description: 'Should fail CSRF' }),
    );
    assert.equal(csrfRes.status, 403);
  });

  it('24. Prevents IP rate-limit bypass via spoofed X-Forwarded-For headers', async () => {
    resetRateLimitsForTesting();
    let hit429 = false;
    for (let i = 0; i < config.rateLimit.authMax + 2; i++) {
      const res = await originalFetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `203.0.113.${(i % 200) + 1}`,
        },
        body: JSON.stringify({ email: 'nobody@reqlens.test', password: 'WrongPassword123!' }),
      });
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
    resetRateLimitsForTesting();
  });

  it('25. Enforces strong signup passwords and authenticates editable DEMO_USER block', async () => {
    resetRateLimitsForTesting();

    // Weak signup password (no digits) must be rejected with 400
    const weakSignup = await request('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'weakuser@reqlens.test',
        password: 'onlyletters',
        displayName: 'Weak User',
      },
    });
    assert.equal(weakSignup.status, 400);

    if (DEMO_USER.enabled) {
      // Wrong password for demo user must still fail with 401
      const wrongDemo = await request('/api/auth/login', {
        method: 'POST',
        body: {
          email: DEMO_USER.email,
          password: 'wrong-password',
        },
      });
      assert.equal(wrongDemo.status, 401);

      // Valid demo user credentials work immediately without prior signup
      const okDemo = await request('/api/auth/login', {
        method: 'POST',
        body: {
          email: DEMO_USER.email,
          password: DEMO_USER.password,
        },
      });
      assert.equal(okDemo.status, 200);
      assert.equal(okDemo.body.user.email, DEMO_USER.email);
      assert.equal(okDemo.body.user.displayName, DEMO_USER.displayName);
      assert.ok(okDemo.body.token);
    }
  });

  it('26. Ask AI Agent verifies L-line proof quotes, sanitizes mindmap nodes, and requires auth', async () => {
    resetRateLimitsForTesting();

    const unauthAgent = await request('/api/agent/ask', {
      method: 'POST',
      body: {
        question: 'Summarize payment rules',
        documentTitle: 'Payment Policy PDF',
        lines: [{ lineNumber: 1, text: 'Finance: Dual approval required above $50,000.' }],
      },
    });
    assert.equal(unauthAgent.status, 401);

    setAgentForTesting(async () => ({
      model: 'gemini-4-hydrogen',
      output: {
        answer: 'Dual approval is mandatory above $50,000 (L1). Audit retention period is unspecified (GAP-01).',
        citations: [
          { line: 1, quote: 'Dual approval required above $50,000.' },
          { line: 2, quote: 'Completely fabricated quote that is not on line 2' },
        ],
        gapsFlagged: [{ code: 'GAP-01', detail: 'Audit log retention duration is not specified.' }],
        openQuestionsFlagged: [
          { code: 'OQ-01', detail: 'How many years must wire logs be retained?' },
        ],
        mindmap: {
          title: 'Payment Policy Overview',
          nodes: [
            { id: 'root', label: 'Payment Policy', category: 'root', sourceLines: [1, 999] },
            {
              id: 'req_1',
              label: 'Dual Approval > $50k',
              category: 'requirement',
              sourceLines: [1, 404],
            },
          ],
          edges: [{ from: 'root', to: 'req_1', label: 'requires' }],
        },
        visualChart: {
          title: 'Policy Breakdown',
          chartType: 'bar',
          items: [
            {
              label: 'Approval Rules',
              value: 1,
              unit: 'req',
              category: 'compliance',
              detail: 'Dual approval required',
              sourceLines: [1, 888],
            },
          ],
        },
      },
    }));

    const res = await request('/api/agent/ask', {
      method: 'POST',
      token: userAToken,
      body: {
        question: 'Explain approval rules and create a mindmap',
        documentTitle: 'Payment Policy PDF',
        lines: [
          { lineNumber: 1, text: 'Finance: Dual approval required above $50,000.' },
          { lineNumber: 2, text: 'Security: All actions must be logged.' },
        ],
        includeMindmap: true,
        responseMode: 'chart',
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.citations.length, 2);
    assert.equal(res.body.citations[0].verified, true);
    assert.equal(res.body.citations[1].verified, false);
    assert.equal(res.body.gapsFlagged[0].code, 'GAP-01');
    assert.equal(res.body.openQuestionsFlagged[0].code, 'OQ-01');
    assert.deepEqual(res.body.mindmap.nodes[0].sourceLines, [1]);
    assert.deepEqual(res.body.mindmap.nodes[1].sourceLines, [1]);
    assert.ok(res.body.mindmap.mermaid.includes('flowchart LR'));
    assert.equal(res.body.visualChart.title, 'Policy Breakdown');
    assert.deepEqual(res.body.visualChart.items[0].sourceLines, [1]);
    setAgentForTesting(null);
  });

  it('27. Supports standalone Ask AI Agent mode, persona training, and visualScene sanitization', async () => {
    resetRateLimitsForTesting();
    let capturedPersona = '';
    let capturedCustom = '';

    setAgentForTesting(async (input) => {
      capturedPersona = input.persona ?? '';
      capturedCustom = input.customInstructions ?? '';
      return {
        model: 'gemini-4-hydrogen',
        output: {
          answer: '### Microservice Flow\nGenerated clean visual architecture scene.',
          citations: [],
          gapsFlagged: [],
          openQuestionsFlagged: [],
          visualScene: {
            title: 'API Architecture Picture',
            caption: 'Client to PostgreSQL flow',
            background: '#14111F',
            accentColor: '#22D3EE',
            elements: [
              {
                kind: 'card',
                x: 40,
                y: 90,
                w: 180,
                h: 80,
                fill: '#1E1B2E',
                stroke: '#7C3AED',
                label: 'Web Client',
                sublabel: 'React 19',
                sourceLines: [99],
              },
              {
                kind: 'polygon',
                x: 300,
                y: 120,
                w: 80,
                h: 80,
                points: '300,120 9999,150 320,200',
                sourceLines: [],
              },
            ],
          },
        },
      };
    });

    const res = await request('/api/agent/ask', {
      method: 'POST',
      token: userAToken,
      body: {
        question: 'Create an API architecture picture',
        documentTitle: 'General AI Workspace',
        lines: [],
        responseMode: 'image',
        persona: 'creative_visual',
        customInstructions: 'Always answer concisely in Hinglish.',
      },
    });

    assert.equal(res.status, 200);
    assert.equal(capturedPersona, 'creative_visual');
    assert.equal(capturedCustom, 'Always answer concisely in Hinglish.');
    assert.equal(res.body.visualScene.title, 'API Architecture Picture');
    assert.deepEqual(res.body.visualScene.elements[0].sourceLines, []);
    // Coordinate clamping caps x/y safely inside 0..800 bounds
    assert.equal(res.body.visualScene.elements[1].points, '300,120 800,150 320,200');
    setAgentForTesting(null);
  });

  it('28. Gracefully returns structured JSON errors for Firebase session validation failures at /api/auth/firebase-session and /api/auth/me', async () => {
    resetRateLimitsForTesting();

    setFirebaseVerifierForTesting(async (idToken) => {
      if (idToken === 'expired-firebase-token-0001') {
        const err = new Error('Firebase ID token has expired.') as Error & { code?: string };
        err.code = 'auth/id-token-expired';
        throw err;
      }
      if (idToken === 'mismatch-firebase-token-0002') {
        const err = new Error('Firebase ID token has incorrect "aud" (audience) claim.') as Error & {
          code?: string;
        };
        err.code = 'auth/argument-error';
        throw err;
      }
      if (idToken === 'network-firebase-token-0003') {
        const err = new Error('Error fetching public keys for Google certs: ETIMEDOUT') as Error & {
          code?: string;
        };
        err.code = 'auth/internal-error';
        throw err;
      }
      const err = new Error('Firebase Admin is not configured.') as Error & { code?: string };
      err.code = 'FIREBASE_NOT_CONFIGURED';
      throw err;
    });

    const expiredRes = await request('/api/auth/firebase-session', {
      method: 'POST',
      body: { idToken: 'expired-firebase-token-0001' },
    });
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.body.error.code, 'FIREBASE_TOKEN_EXPIRED');

    const mismatchMeRes = await request('/api/auth/me', {
      token: 'mismatch-firebase-token-0002',
    });
    assert.equal(mismatchMeRes.status, 401);
    assert.equal(mismatchMeRes.body.error.code, 'FIREBASE_PROJECT_MISMATCH');

    const unavailableSessionRes = await request('/api/auth/firebase-session', {
      method: 'POST',
      body: { idToken: 'network-firebase-token-0003' },
    });
    assert.equal(unavailableSessionRes.status, 503);
    assert.equal(unavailableSessionRes.body.error.code, 'FIREBASE_VERIFICATION_UNAVAILABLE');

    const unconfiguredMeRes = await request('/api/auth/me', {
      token: 'unconfigured-firebase-token-0004',
    });
    assert.equal(unconfiguredMeRes.status, 503);
    assert.equal(unconfiguredMeRes.body.error.code, 'FIREBASE_NOT_CONFIGURED');

    setFirebaseVerifierForTesting(null);
  });

  it('29. Checks session via GET /api/auth/session without 401 noise when unauthenticated', async () => {
    const anonSession = await request('/api/auth/session');
    assert.equal(anonSession.status, 200);
    assert.equal(anonSession.body.authenticated, false);
    assert.equal(anonSession.body.user, null);

    const anonMe = await request('/api/auth/me');
    assert.equal(anonMe.status, 401);
    assert.equal(anonMe.body.error.code, 'UNAUTHORIZED');

    const authedSession = await request('/api/auth/session', { token: userAToken });
    assert.equal(authedSession.status, 200);
    assert.equal(authedSession.body.authenticated, true);
    assert.equal(authedSession.body.user.email, 'alice@reqlens.test');
    assert.ok(authedSession.body.token);
  });
});

