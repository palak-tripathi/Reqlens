export type AuthProviderType = 'email' | 'google';
export type ProcessingStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type ItemType =
  | 'requirement'
  | 'conflict'
  | 'gap'
  | 'user_story'
  | 'open_question'
  | 'stakeholder';
export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'unverified';
export type RequirementCategory = 'functional' | 'non_functional' | 'compliance';
export type PriorityLevel = 'high' | 'medium' | 'low' | 'unspecified';
export type ConflictType =
  | 'payment_method'
  | 'business_rule'
  | 'stakeholder_instruction'
  | 'scope_expectation'
  | 'technical_constraint';
export type GapType = 'missing_info' | 'inferred_suggestion';

export interface User {
  id: string;
  uid?: string;
  email: string;
  displayName: string;
  authProvider: AuthProviderType;
}

export interface ProjectSummary {
  id: string;
  userId: string;
  name: string;
  description: string;
  transcriptCount: number;
  completedCount: number;
  pendingReviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptRecord {
  id: string;
  projectId: string;
  userId: string;
  title: string;
  originalText: string;
  lineCount: number;
  processingStatus: ProcessingStatus;
  errorMessage: string | null;
  itemCount?: number;
  approvedCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface NumberedLine {
  lineNumber: number;
  text: string;
}

export interface RequirementData {
  category: RequirementCategory;
  title?: string;
  description: string;
  priority: PriorityLevel;
  stakeholder?: string;
}

export interface ConflictData {
  conflictType: ConflictType;
  title: string;
  statementA: string;
  statementALines: number[];
  stakeholderA: string;
  statementB: string;
  statementBLines: number[];
  stakeholderB: string;
  explanation: string;
  clarificationQuestion: string;
  resolutionStatus?: 'unresolved' | 'resolved_a' | 'resolved_b' | 'resolved_custom';
}

export interface GapData {
  area: string;
  gapType: GapType;
  title: string;
  description: string;
  impact: string;
  suggestion: string;
}

export interface UserStoryData {
  story: string;
  acceptanceCriteria: string[];
  relatedRequirementCodes?: string[];
}

export interface OpenQuestionData {
  question: string;
  ambiguityReason: string;
  relatedCode?: string;
}

export interface StakeholderData {
  nameOrRole: string;
  statements?: string[];
  relatedRequirements?: string[];
  conflicts?: string[];
  interest: string;
  influence: PriorityLevel;
}

export interface ExtractedItemRecord {
  id: string;
  transcriptId: string;
  projectId: string;
  userId: string;
  itemType: ItemType;
  displayCode: string;
  itemData:
    | RequirementData
    | ConflictData
    | GapData
    | UserStoryData
    | OpenQuestionData
    | StakeholderData;
  sourceLines: number[];
  reviewStatus: ReviewStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptDetailResponse {
  transcript: TranscriptRecord;
  project: ProjectSummary;
  items: ExtractedItemRecord[];
  lines: NumberedLine[];
}

export interface AuthProvidersStatus {
  googleOAuthConfigured: boolean;
  aiConfigured: boolean;
}

export interface DashboardStats {
  totalProjects: number;
  totalTranscripts: number;
  totalExtractedItems: number;
  pendingReviews: number;
  approvedItems: number;
}

export interface ActivityEvent {
  id: string;
  kind: 'project' | 'transcript' | 'review';
  title: string;
  detail: string;
  timestamp: string;
  projectId: string;
  transcriptId?: string;
}

export interface DashboardSummary {
  stats: DashboardStats;
  recentProjects: ProjectSummary[];
  recentActivity: ActivityEvent[];
}

export interface HealthStatus {
  status: string;
  aiConfigured: boolean;
  model: string;
  transcribeModel?: string;
}

export interface PublicAnalyzePreviewResponse {
  model: string;
  lineCount: number;
  lines: NumberedLine[];
  extraction: {
    requirements: Array<{
      code: string;
      category: RequirementCategory;
      title?: string;
      description: string;
      priority: PriorityLevel;
      stakeholder?: string;
      sourceLines: number[];
      verified: boolean;
    }>;
    conflicts?: Array<{
      code: string;
      conflictType: ConflictType;
      title: string;
      statementA: string;
      statementALines: number[];
      stakeholderA: string;
      statementB: string;
      statementBLines: number[];
      stakeholderB: string;
      explanation: string;
      clarificationQuestion: string;
      sourceLines: number[];
      verified: boolean;
    }>;
    gaps?: Array<{
      code: string;
      area: string;
      gapType: GapType;
      title: string;
      description: string;
      impact: string;
      suggestion: string;
      sourceLines: number[];
      verified: boolean;
    }>;
    userStories: Array<{
      code: string;
      story: string;
      acceptanceCriteria: string[];
      relatedRequirementCodes?: string[];
      sourceLines: number[];
      verified: boolean;
    }>;
    openQuestions: Array<{
      code: string;
      question: string;
      ambiguityReason: string;
      relatedCode?: string;
      sourceLines: number[];
      verified: boolean;
    }>;
    stakeholders: Array<{
      code: string;
      nameOrRole: string;
      statements?: string[];
      relatedRequirements?: string[];
      conflicts?: string[];
      interest: string;
      influence: PriorityLevel;
      sourceLines: number[];
      verified: boolean;
    }>;
  };
}

export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface WebhookSummary {
  id: string;
  name: string;
  targetUrl: string;
  headerName: string;
  secretHint: string | null;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface WebhookDispatchResponse {
  delivered: boolean;
  upstreamStatus: number;
  itemCount: number;
}

export interface AudioTranscribeResponse {
  transcriptText: string;
  model: string;
}

export interface ExecutiveSummaryResponse {
  model: string;
  summary: {
    executiveSummary: string;
    readinessAssessment: string;
    keyRisks: string[];
    recommendedNextSteps: string[];
  };
}

// --- Ask AI Agent Workspace Types ---
export type AgentDocumentKind = 'transcript' | 'pdf' | 'summary' | 'json';

export interface AgentDocument {
  id: string;
  transcriptId?: string;
  title: string;
  kind: AgentDocumentKind;
  fileName?: string;
  lineCount: number;
  lines: NumberedLine[];
  createdAt: string;
}

export interface AgentKnowledgeItem {
  id: string;
  title: string;
  category: string;
  content: string;
  enabled: boolean;
  createdAt: string;
}

export interface AgentCitation {
  line: number;
  quote: string;
  sourceLineText?: string;
  verified: boolean;
}

export interface AgentFlaggedItem {
  code: string;
  detail: string;
}

export type AgentMindmapCategory =
  | 'root'
  | 'requirement'
  | 'conflict'
  | 'gap'
  | 'open_question'
  | 'stakeholder'
  | 'topic';

export interface AgentMindmapNode {
  id: string;
  label: string;
  category: AgentMindmapCategory;
  sourceLines: number[];
}

export interface AgentMindmapEdge {
  from: string;
  to: string;
  label?: string;
}

export interface AgentMindmap {
  title: string;
  nodes: AgentMindmapNode[];
  edges: AgentMindmapEdge[];
  mermaid: string;
}

export type AgentResponseMode = 'auto' | 'table' | 'mindmap' | 'chart' | 'image';
export type AgentPersona = 'general_pro' | 'architect' | 'ba_auditor' | 'creative_visual';

export interface AgentVisualChartItem {
  label: string;
  value: number;
  unit?: string;
  category?: string;
  detail?: string;
  sourceLines: number[];
}

export interface AgentVisualChart {
  title: string;
  chartType: 'bar' | 'breakdown' | 'comparison';
  items: AgentVisualChartItem[];
}

export interface AgentVisualSceneElement {
  kind: 'rect' | 'circle' | 'ellipse' | 'line' | 'polygon' | 'card' | 'badge';
  x: number;
  y: number;
  w: number;
  h: number;
  x2?: number;
  y2?: number;
  r?: number;
  rx?: number;
  points?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  label?: string;
  sublabel?: string;
  textColor?: string;
  sourceLines: number[];
}

export interface AgentVisualScene {
  title: string;
  caption?: string;
  background: string;
  accentColor: string;
  elements: AgentVisualSceneElement[];
}

export interface AgentTrainingProfile {
  persona: AgentPersona;
  customInstructions: string;
  updatedAt: string;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations: AgentCitation[];
  gapsFlagged: AgentFlaggedItem[];
  openQuestionsFlagged: AgentFlaggedItem[];
  mindmap?: AgentMindmap;
  visualChart?: AgentVisualChart;
  visualScene?: AgentVisualScene;
  model?: string;
  createdAt: string;
}

export interface AgentChatSession {
  id: string;
  transcriptId?: string;
  documentId: string;
  title: string;
  messages: AgentMessage[];
  updatedAt: string;
}

export interface AskAgentRequest {
  question: string;
  documentTitle: string;
  lines: NumberedLine[];
  extractedItemsSummary?: string[];
  knowledgeItems?: Array<{
    title: string;
    category: string;
    content: string;
  }>;
  history?: Array<{
    role: 'user' | 'assistant';
    text: string;
  }>;
  includeMindmap?: boolean;
  responseMode?: AgentResponseMode;
  persona?: AgentPersona;
  customInstructions?: string;
}

export interface AskAgentResponse {
  model: string;
  answer: string;
  citations: AgentCitation[];
  gapsFlagged: AgentFlaggedItem[];
  openQuestionsFlagged: AgentFlaggedItem[];
  mindmap?: AgentMindmap;
  visualChart?: AgentVisualChart;
  visualScene?: AgentVisualScene;
}


