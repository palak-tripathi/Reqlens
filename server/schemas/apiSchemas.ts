import { z } from 'zod';

const stripControlChars = (val: string) =>
  val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();

const stripMultilineControlChars = (val: string) =>
  val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

// --- Auth Schemas ---
const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password cannot exceed 128 characters.')
  .regex(/[A-Za-z]/, 'Password must include at least one letter.')
  .regex(/\d/, 'Password must include at least one number.');

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254),
  password: strongPasswordSchema,
  displayName: z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .min(2, 'Display name must be at least 2 characters.')
        .max(80, 'Display name cannot exceed 80 characters.'),
    ),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254),
  password: z.string().min(1, 'Password is required.').max(128),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset token.').max(256),
  newPassword: strongPasswordSchema,
});

export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .min(2, 'Display name must be at least 2 characters.')
        .max(80, 'Display name cannot exceed 80 characters.'),
    ),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(128),
  newPassword: strongPasswordSchema,
});

// --- Project Schemas ---
export const createProjectSchema = z.object({
  name: z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .min(2, 'Project name must be at least 2 characters.')
        .max(120, 'Project name cannot exceed 120 characters.'),
    ),
  description: z
    .string()
    .transform(stripControlChars)
    .pipe(z.string().max(500, 'Description cannot exceed 500 characters.'))
    .optional()
    .default(''),
});

export const updateProjectSchema = z
  .object({
    name: z.string().transform(stripControlChars).pipe(z.string().min(2).max(120)).optional(),
    description: z.string().transform(stripControlChars).pipe(z.string().max(500)).optional(),
  })
  .refine((data) => data.name !== undefined || data.description !== undefined, {
    message: 'At least one field must be provided to update the project.',
  });

// --- Transcript & Audio Schemas ---
export const createTranscriptSchema = z.object({
  projectId: z.string().uuid('Invalid project ID.'),
  title: z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .min(2, 'Transcript title must be at least 2 characters.')
        .max(160, 'Transcript title cannot exceed 160 characters.'),
    ),
  originalText: z
    .string()
    .transform(stripMultilineControlChars)
    .pipe(z.string().min(20, 'Transcript text must be at least 20 characters.')),
});

export const transcribeAudioSchema = z.object({
  audioBase64: z
    .string()
    .trim()
    .min(32, 'Recorded or uploaded audio appears empty.')
    .max(14_000_000, 'Audio payload exceeds the 10 MB upload limit.'),
  mimeType: z.enum([
    'audio/webm',
    'audio/webm;codecs=opus',
    'audio/mp3',
    'audio/mpeg',
    'audio/wav',
    'audio/wave',
    'audio/x-wav',
    'audio/ogg',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/m4a',
    'audio/x-m4a',
    'audio/aac',
  ]),
});

// --- AI Extraction Output Schemas ---
export const requirementCategorySchema = z.enum(['functional', 'non_functional', 'compliance']);
export const conflictTypeSchema = z.enum([
  'payment_method',
  'business_rule',
  'stakeholder_instruction',
  'scope_expectation',
  'technical_constraint',
]);
export const gapTypeSchema = z.enum(['missing_info', 'inferred_suggestion']);

export const requirementExtractionSchema = z.object({
  code: z.string().trim().min(2).max(20),
  category: requirementCategorySchema,
  title: z.string().trim().min(2).max(240).optional().default(''),
  description: z.string().trim().min(5).max(1500),
  priority: z.enum(['high', 'medium', 'low', 'unspecified']).default('unspecified'),
  stakeholder: z.string().trim().max(180).optional().default('Unspecified'),
  sourceLines: z.array(z.number().int().positive()).max(30),
});

export const conflictExtractionSchema = z.object({
  code: z.string().trim().min(2).max(20),
  conflictType: conflictTypeSchema.default('business_rule'),
  title: z.string().trim().min(3).max(240),
  statementA: z.string().trim().min(5).max(1200),
  statementALines: z.array(z.number().int().positive()).max(20),
  stakeholderA: z.string().trim().min(1).max(180),
  statementB: z.string().trim().min(5).max(1200),
  statementBLines: z.array(z.number().int().positive()).max(20),
  stakeholderB: z.string().trim().min(1).max(180),
  explanation: z.string().trim().min(5).max(1500),
  clarificationQuestion: z.string().trim().min(5).max(1000),
  sourceLines: z.array(z.number().int().positive()).max(30).default([]),
});

export const gapExtractionSchema = z.object({
  code: z.string().trim().min(2).max(20),
  area: z.string().trim().min(2).max(180),
  gapType: gapTypeSchema.default('missing_info'),
  title: z.string().trim().min(3).max(240),
  description: z.string().trim().min(5).max(1500),
  impact: z.string().trim().min(3).max(1000),
  suggestion: z.string().trim().min(3).max(1200),
  sourceLines: z.array(z.number().int().positive()).max(30).default([]),
});

export const userStoryExtractionSchema = z.object({
  code: z.string().trim().min(2).max(20),
  story: z.string().trim().min(10).max(1500),
  acceptanceCriteria: z.array(z.string().trim().min(3).max(800)).min(1).max(15),
  relatedRequirementCodes: z.array(z.string().trim().min(2).max(30)).max(20).optional().default([]),
  sourceLines: z.array(z.number().int().positive()).max(30),
});

export const openQuestionExtractionSchema = z.object({
  code: z.string().trim().min(2).max(20),
  question: z.string().trim().min(5).max(1200),
  ambiguityReason: z.string().trim().min(5).max(1200),
  relatedCode: z.string().trim().max(30).optional().default(''),
  sourceLines: z.array(z.number().int().positive()).max(30),
});

export const stakeholderExtractionSchema = z.object({
  code: z.string().trim().min(2).max(20),
  nameOrRole: z.string().trim().min(2).max(200),
  statements: z.array(z.string().trim().min(2).max(500)).max(30).optional().default([]),
  relatedRequirements: z.array(z.string().trim().min(2).max(30)).max(30).optional().default([]),
  conflicts: z.array(z.string().trim().min(2).max(30)).max(20).optional().default([]),
  interest: z.string().trim().min(3).max(800),
  influence: z.enum(['high', 'medium', 'low', 'unspecified']).default('unspecified'),
  sourceLines: z.array(z.number().int().positive()).max(30),
});

export const aiExtractionResponseSchema = z.object({
  requirements: z.array(requirementExtractionSchema).max(60).default([]),
  conflicts: z.array(conflictExtractionSchema).max(40).default([]),
  gaps: z.array(gapExtractionSchema).max(40).default([]),
  userStories: z.array(userStoryExtractionSchema).max(60).default([]),
  openQuestions: z.array(openQuestionExtractionSchema).max(60).default([]),
  stakeholders: z.array(stakeholderExtractionSchema).max(40).default([]),
});

export type AIExtractionResponse = z.infer<typeof aiExtractionResponseSchema>;

// --- Item Patch Schema ---
export const itemTypeSchema = z.enum([
  'requirement',
  'conflict',
  'gap',
  'user_story',
  'open_question',
  'stakeholder',
]);
export const reviewStatusSchema = z.enum(['pending', 'approved', 'rejected', 'unverified']);

export const requirementItemDataSchema = z.object({
  category: requirementCategorySchema,
  title: z.string().trim().max(240).optional(),
  description: z.string().trim().min(3).max(1500),
  priority: z.enum(['high', 'medium', 'low', 'unspecified']),
  stakeholder: z.string().trim().max(180).optional(),
});

export const conflictItemDataSchema = z.object({
  conflictType: conflictTypeSchema.optional().default('business_rule'),
  title: z.string().trim().min(3).max(240),
  statementA: z.string().trim().min(3).max(1200),
  statementALines: z.array(z.number().int().positive()).max(20).default([]),
  stakeholderA: z.string().trim().min(1).max(180),
  statementB: z.string().trim().min(3).max(1200),
  statementBLines: z.array(z.number().int().positive()).max(20).default([]),
  stakeholderB: z.string().trim().min(1).max(180),
  explanation: z.string().trim().min(3).max(1500),
  clarificationQuestion: z.string().trim().min(3).max(1000),
  resolutionStatus: z
    .enum(['unresolved', 'resolved_a', 'resolved_b', 'resolved_custom'])
    .optional()
    .default('unresolved'),
});

export const gapItemDataSchema = z.object({
  area: z.string().trim().min(2).max(180),
  gapType: gapTypeSchema.optional().default('missing_info'),
  title: z.string().trim().min(3).max(240),
  description: z.string().trim().min(3).max(1500),
  impact: z.string().trim().min(2).max(1000),
  suggestion: z.string().trim().min(2).max(1200),
});

export const userStoryItemDataSchema = z.object({
  story: z.string().trim().min(5).max(1500),
  acceptanceCriteria: z.array(z.string().trim().min(2).max(800)).min(1).max(20),
  relatedRequirementCodes: z.array(z.string().trim().min(2).max(30)).max(20).optional(),
});

export const openQuestionItemDataSchema = z.object({
  question: z.string().trim().min(3).max(1200),
  ambiguityReason: z.string().trim().min(3).max(1200),
  relatedCode: z.string().trim().max(30).optional(),
});

export const stakeholderItemDataSchema = z.object({
  nameOrRole: z.string().trim().min(2).max(200),
  statements: z.array(z.string().trim().max(500)).max(30).optional(),
  relatedRequirements: z.array(z.string().trim().max(30)).max(30).optional(),
  conflicts: z.array(z.string().trim().max(30)).max(20).optional(),
  interest: z.string().trim().min(2).max(1000),
  influence: z.enum(['high', 'medium', 'low', 'unspecified']),
});

export const updateItemSchema = z
  .object({
    reviewStatus: reviewStatusSchema.optional(),
    sourceLines: z.array(z.number().int().positive()).max(30).optional(),
    itemData: z.record(z.string(), z.unknown()).optional(),
  })
  .refine(
    (data) =>
      data.reviewStatus !== undefined ||
      data.sourceLines !== undefined ||
      data.itemData !== undefined,
    { message: 'At least one field must be supplied to update an item.' },
  );

// --- Public Live API, Personal API Keys & Custom Webhook Schemas ---
export const publicAnalyzePreviewSchema = z.object({
  transcriptText: z
    .string()
    .trim()
    .min(20, 'Please enter at least 20 characters of meeting dialogue.')
    .max(2500, 'Public sandbox transcripts are capped at 2,500 characters.'),
});

export const createApiKeySchema = z.object({
  name: z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .min(2, 'Key name must be at least 2 characters.')
        .max(60, 'Key name cannot exceed 60 characters.'),
    ),
});

export const createWebhookSchema = z.object({
  name: z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .min(2, 'Webhook name must be at least 2 characters.')
        .max(60, 'Webhook name cannot exceed 60 characters.'),
    ),
  targetUrl: z
    .string()
    .transform(stripControlChars)
    .pipe(
      z
        .string()
        .url('Please enter a valid HTTPS URL.')
        .max(500, 'URL cannot exceed 500 characters.'),
    ),
  headerName: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]+$/, 'Header name may only contain letters, digits, and hyphens.')
    .min(2)
    .max(64)
    .optional()
    .default('X-ReqLens-Token'),
  secret: z
    .string()
    .transform(stripControlChars)
    .pipe(z.string().max(256, 'Secret token cannot exceed 256 characters.'))
    .optional()
    .default(''),
});

export const dispatchWebhookSchema = z.object({
  transcriptId: z.string().uuid('Invalid transcript identifier.'),
});

export const executiveSummaryResponseSchema = z.object({
  executiveSummary: z.string().trim().min(10).max(1800),
  readinessAssessment: z.string().trim().min(5).max(600),
  keyRisks: z.array(z.string().trim().min(3).max(400)).max(8).default([]),
  recommendedNextSteps: z.array(z.string().trim().min(3).max(400)).max(8).default([]),
});

export type ExecutiveSummaryResponse = z.infer<typeof executiveSummaryResponseSchema>;

// --- Ask AI Agent Schemas ---
const SAFE_HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

export const agentPersonaSchema = z.enum([
  'general_pro',
  'architect',
  'ba_auditor',
  'creative_visual',
]);

export const askAgentRequestSchema = z.object({
  question: z
    .string()
    .transform(stripMultilineControlChars)
    .pipe(
      z
        .string()
        .trim()
        .min(2, 'Please enter a question or prompt for the AI Agent.')
        .max(4000, 'Question cannot exceed 4,000 characters.'),
    ),
  documentTitle: z
    .string()
    .transform(stripControlChars)
    .pipe(z.string().min(1).max(200))
    .optional()
    .default('General AI Workspace'),
  lines: z
    .array(
      z.object({
        lineNumber: z.number().int().positive().max(5000),
        text: z.string().transform(stripControlChars).pipe(z.string().max(1500)),
      }),
    )
    .max(1200, 'Active document cannot exceed 1,200 numbered lines per query.')
    .optional()
    .default([]),
  extractedItemsSummary: z
    .array(z.string().transform(stripControlChars).pipe(z.string().max(800)))
    .max(120)
    .optional()
    .default([]),
  knowledgeItems: z
    .array(
      z.object({
        title: z.string().transform(stripControlChars).pipe(z.string().min(1).max(120)),
        category: z.string().transform(stripControlChars).pipe(z.string().min(1).max(60)),
        content: z.string().transform(stripMultilineControlChars).pipe(z.string().trim().min(1).max(3000)),
      }),
    )
    .max(20)
    .optional()
    .default([]),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().transform(stripMultilineControlChars).pipe(z.string().trim().max(2500)),
      }),
    )
    .max(16)
    .optional()
    .default([]),
  includeMindmap: z.boolean().optional().default(false),
  responseMode: z
    .enum(['auto', 'table', 'mindmap', 'chart', 'image'])
    .optional()
    .default('auto'),
  persona: agentPersonaSchema.optional().default('general_pro'),
  customInstructions: z
    .string()
    .transform(stripMultilineControlChars)
    .pipe(z.string().trim().max(1500))
    .optional()
    .default(''),
});

export const agentMindmapNodeSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(120),
  category: z
    .enum(['root', 'requirement', 'conflict', 'gap', 'open_question', 'stakeholder', 'topic'])
    .default('topic'),
  sourceLines: z.array(z.number().int().positive()).max(15).default([]),
});

export const agentMindmapEdgeSchema = z.object({
  from: z.string().trim().min(1).max(40),
  to: z.string().trim().min(1).max(40),
  label: z.string().trim().max(40).optional().default(''),
});

export const agentVisualChartSchema = z.object({
  title: z.string().trim().min(2).max(140),
  chartType: z.enum(['bar', 'breakdown', 'comparison']).default('bar'),
  items: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80),
        value: z.number().finite().min(0).max(1_000_000),
        unit: z.string().trim().max(20).optional().default(''),
        category: z.string().trim().max(40).optional().default(''),
        detail: z.string().trim().max(200).optional().default(''),
        sourceLines: z.array(z.number().int().positive()).max(15).default([]),
      }),
    )
    .min(1)
    .max(12),
});

export const agentVisualSceneElementSchema = z.object({
  kind: z.enum(['rect', 'circle', 'ellipse', 'line', 'polygon', 'card', 'badge']),
  x: z.number().finite().min(-50).max(850).optional().default(40),
  y: z.number().finite().min(-50).max(520).optional().default(40),
  w: z.number().finite().min(0).max(850).optional().default(140),
  h: z.number().finite().min(0).max(520).optional().default(64),
  x2: z.number().finite().min(-50).max(850).optional(),
  y2: z.number().finite().min(-50).max(520).optional(),
  r: z.number().finite().min(1).max(400).optional(),
  rx: z.number().finite().min(0).max(400).optional(),
  points: z.string().trim().max(240).optional(),
  fill: z.string().trim().regex(SAFE_HEX_COLOR_REGEX).optional().catch(undefined),
  stroke: z.string().trim().regex(SAFE_HEX_COLOR_REGEX).optional().catch(undefined),
  strokeWidth: z.number().finite().min(0).max(16).optional(),
  opacity: z.number().finite().min(0.05).max(1).optional(),
  label: z.string().trim().max(80).optional(),
  sublabel: z.string().trim().max(110).optional(),
  textColor: z.string().trim().regex(SAFE_HEX_COLOR_REGEX).optional().catch(undefined),
  sourceLines: z.array(z.number().int().positive()).max(10).optional().default([]),
});

export const agentVisualSceneSchema = z.object({
  title: z.string().trim().min(2).max(140),
  caption: z.string().trim().max(260).optional().default(''),
  background: z.string().trim().regex(SAFE_HEX_COLOR_REGEX).optional().catch('#0E1422'),
  accentColor: z.string().trim().regex(SAFE_HEX_COLOR_REGEX).optional().catch('#6366F1'),
  elements: z.array(agentVisualSceneElementSchema).min(1).max(48),
});

export const agentLlmOutputSchema = z.object({
  answer: z.string().trim().min(3).max(16000),
  citations: z
    .array(
      z.object({
        line: z.number().int().positive(),
        quote: z.string().trim().min(2).max(300),
      }),
    )
    .max(25)
    .default([]),
  gapsFlagged: z
    .array(
      z.object({
        code: z.string().trim().min(2).max(20),
        detail: z.string().trim().min(3).max(400),
      }),
    )
    .max(12)
    .default([]),
  openQuestionsFlagged: z
    .array(
      z.object({
        code: z.string().trim().min(2).max(20),
        detail: z.string().trim().min(3).max(400),
      }),
    )
    .max(12)
    .default([]),
  mindmap: z
    .object({
      title: z.string().trim().min(2).max(120),
      nodes: z.array(agentMindmapNodeSchema).min(1).max(24),
      edges: z.array(agentMindmapEdgeSchema).max(32).default([]),
    })
    .optional(),
  visualChart: agentVisualChartSchema.optional(),
  visualScene: agentVisualSceneSchema.optional(),
});

export type AgentPersonaInput = z.infer<typeof agentPersonaSchema>;
export type AskAgentRequestInput = z.infer<typeof askAgentRequestSchema>;
export type AgentLlmOutput = z.infer<typeof agentLlmOutputSchema>;


