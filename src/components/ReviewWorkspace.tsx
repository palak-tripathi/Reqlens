import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  Download,
  FileJson,
  FileText,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMountedRef } from '../hooks/useMountedRef';
import {
  apiClient,
  ApiClientError,
  getCachedTranscriptDetail,
} from '../lib/apiClient';
import type {
  ConflictData,
  ConflictType,
  ExecutiveSummaryResponse,
  ExtractedItemRecord,
  GapData,
  GapType,
  NumberedLine,
  OpenQuestionData,
  PriorityLevel,
  ProjectSummary,
  RequirementCategory,
  RequirementData,
  ReviewStatus,
  StakeholderData,
  TranscriptRecord,
  UserStoryData,
} from '../types/reqlens';
import { sanitizeMultilineText, sanitizePlainText } from '../utils/sanitize';
import { parseSourceLinesInput } from '../utils/transcript';
import { ExportModal } from './ExportModal';
import type { AppRoute } from './Navbar';

const AskAgentModal = lazy(() =>
  import('./AskAgentModal').then((m) => ({ default: m.AskAgentModal })),
);

interface ReviewWorkspaceProps {
  transcriptId: string;
  onNavigate: (next: AppRoute) => void;
}

type ReviewTab =
  | 'requirement'
  | 'conflict'
  | 'gap'
  | 'user_story'
  | 'open_question'
  | 'stakeholder';
type StatusFilter = 'all' | ReviewStatus;
type CategoryFilter = 'all' | RequirementCategory;

function formatConflictTypeLabel(type: ConflictType | string): string {
  switch (type) {
    case 'payment_method':
      return 'Payment Method Conflict';
    case 'business_rule':
      return 'Business Rule Conflict';
    case 'stakeholder_instruction':
      return 'Stakeholder Conflict';
    case 'scope_expectation':
      return 'Scope Conflict';
    case 'technical_constraint':
      return 'Technical Conflict';
    default:
      return 'Conflict';
  }
}

function formatCategoryLabel(category: RequirementCategory): string {
  switch (category) {
    case 'functional':
      return 'Functional';
    case 'non_functional':
      return 'Non-Functional';
    case 'compliance':
      return 'Compliance';
    default:
      return 'Functional';
  }
}

function sanitizeDraftPayload(draft: Record<string, unknown>): Record<string, unknown> {
  const plainKeys = new Set([
    'title',
    'stakeholder',
    'stakeholderA',
    'stakeholderB',
    'area',
    'nameOrRole',
    'relatedCode',
  ]);
  const multilineKeys = new Set([
    'description',
    'statementA',
    'statementB',
    'explanation',
    'clarificationQuestion',
    'impact',
    'suggestion',
    'story',
    'question',
    'ambiguityReason',
    'interest',
  ]);

  const cleaned: Record<string, unknown> = { ...draft };
  for (const [key, value] of Object.entries(cleaned)) {
    if (typeof value === 'string') {
      if (plainKeys.has(key)) {
        cleaned[key] = sanitizePlainText(value, 240);
      } else if (multilineKeys.has(key)) {
        cleaned[key] = sanitizeMultilineText(value, 2000);
      }
    } else if (key === 'acceptanceCriteria' && Array.isArray(value)) {
      cleaned[key] = value
        .map((entry) => (typeof entry === 'string' ? sanitizePlainText(entry, 500) : ''))
        .filter(Boolean);
    }
  }
  return cleaned;
}

function StatusLabel({ status }: { status: ReviewStatus }) {
  switch (status) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#059669] dark:text-[#34D399]">
          <Check className="h-3.5 w-3.5" />
          <span>Approved</span>
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#BE123C] dark:text-[#FDA4AF]">
          <X className="h-3.5 w-3.5" />
          <span>Rejected</span>
        </span>
      );
    case 'unverified':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309] dark:text-[#FBBF24]">
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>Unverified</span>
        </span>
      );
    default:
      return (
        <span className="text-xs font-medium text-[#475569] dark:text-[#94A3B8]">
          Pending review
        </span>
      );
  }
}

export function ReviewWorkspace({ transcriptId, onNavigate }: ReviewWorkspaceProps) {
  const mountedRef = useMountedRef();
  const jsonRevokeTimerRef = useRef<number | null>(null);

  const initialCached = useMemo(
    () => getCachedTranscriptDetail(transcriptId),
    [transcriptId],
  );

  const [project, setProject] = useState<ProjectSummary | null>(
    () => initialCached?.project ?? null,
  );
  const [transcript, setTranscript] = useState<TranscriptRecord | null>(
    () => initialCached?.transcript ?? null,
  );
  const [items, setItems] = useState<ExtractedItemRecord[]>(
    () => initialCached?.items ?? [],
  );
  const [lines, setLines] = useState<NumberedLine[]>(
    () => initialCached?.lines ?? [],
  );
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ReviewTab>('requirement');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [highlightedLines, setHighlightedLines] = useState<number[]>([]);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, unknown>>({});
  const [editSourceLinesText, setEditSourceLinesText] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [showExportModal, setShowExportModal] = useState(false);
  const [showAskAgent, setShowAskAgent] = useState(false);
  const [summaryData, setSummaryData] = useState<ExecutiveSummaryResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [downloadingJson, setDownloadingJson] = useState(false);

  const [mobilePane, setMobilePane] = useState<'items' | 'transcript'>('items');
  const [mobileSourceSheetOpen, setMobileSourceSheetOpen] = useState(false);

  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const mobileSheetLineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    const onOpenReviewAgent = () => setShowAskAgent(true);
    window.addEventListener('reqlens:open-review-agent', onOpenReviewAgent);
    return () => {
      window.removeEventListener('reqlens:open-review-agent', onOpenReviewAgent);
      if (jsonRevokeTimerRef.current !== null) {
        window.clearTimeout(jsonRevokeTimerRef.current);
        jsonRevokeTimerRef.current = null;
      }
    };
  }, []);

  const loadDetail = useCallback(async (background = false) => {
    if (!background) {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await apiClient.getTranscriptDetail(transcriptId);
      if (!mountedRef.current) return;
      setProject(data.project);
      setTranscript(data.transcript);
      setItems(data.items);
      setLines(data.lines);
    } catch (err) {
      if (mountedRef.current && !background) {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load review workspace.',
        );
      }
    } finally {
      if (mountedRef.current && !background) setLoading(false);
    }
  }, [mountedRef, transcriptId]);

  useEffect(() => {
    const cached = getCachedTranscriptDetail(transcriptId);
    if (cached) {
      setProject(cached.project);
      setTranscript(cached.transcript);
      setItems(cached.items);
      setLines(cached.lines);
      setLoading(false);
      return;
    }
    void loadDetail(false);
  }, [loadDetail, transcriptId]);

  const jumpToSourceLines = (targetLines: number[], focusLine: number, itemId: string) => {
    setHighlightedLines(targetLines);
    setActiveItemId(itemId);
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    if (!isDesktop && mobilePane === 'items') {
      setMobileSourceSheetOpen(true);
      window.setTimeout(() => {
        const sheetEl = mobileSheetLineRefs.current[focusLine];
        if (sheetEl) {
          sheetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 60);
      return;
    }
    const el = lineRefs.current[focusLine];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleSetReviewStatus = async (item: ExtractedItemRecord, nextStatus: ReviewStatus) => {
    setSavingItemId(item.id);
    setError(null);
    try {
      const res = await apiClient.updateItem(item.id, { reviewStatus: nextStatus });
      if (!mountedRef.current) return;
      setItems((prev) => prev.map((it) => (it.id === res.item.id ? res.item : it)));
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to persist review decision.',
        );
      }
    } finally {
      if (mountedRef.current) setSavingItemId(null);
    }
  };

  const startEditing = (item: ExtractedItemRecord) => {
    setEditingItemId(item.id);
    setEditError(null);
    setEditDraft({ ...(item.itemData as unknown as Record<string, unknown>) });
    setEditSourceLinesText(item.sourceLines.map((n) => `L${n}`).join(', '));
  };

  const handleSaveEdit = async (item: ExtractedItemRecord) => {
    setEditError(null);
    const parsedLines = parseSourceLinesInput(editSourceLinesText);
    if (transcript) {
      const outOfRange = parsedLines.some((n) => n < 1 || n > transcript.lineCount);
      if (outOfRange) {
        setEditError(`Source lines must be between L1 and L${transcript.lineCount}.`);
        return;
      }
    }

    setSavingItemId(item.id);
    try {
      const nextStatus: ReviewStatus =
        item.reviewStatus === 'unverified' && parsedLines.length > 0
          ? 'pending'
          : item.reviewStatus;

      const sanitizedDraft = sanitizeDraftPayload(editDraft);
      const res = await apiClient.updateItem(item.id, {
        itemData: sanitizedDraft,
        sourceLines: parsedLines,
        reviewStatus: nextStatus,
      });

      if (!mountedRef.current) return;
      setItems((prev) => prev.map((it) => (it.id === res.item.id ? res.item : it)));
      setEditingItemId(null);
    } catch (err) {
      if (mountedRef.current) {
        setEditError(
          err instanceof ApiClientError ? err.message : 'Unable to save item changes.',
        );
      }
    } finally {
      if (mountedRef.current) setSavingItemId(null);
    }
  };

  const handleGenerateSummary = async () => {
    setLoadingSummary(true);
    setError(null);
    try {
      const res = await apiClient.generateTranscriptSummary(transcriptId);
      if (mountedRef.current) setSummaryData(res);
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to generate executive brief.',
        );
      }
    } finally {
      if (mountedRef.current) setLoadingSummary(false);
    }
  };

  const handleDownloadJson = async () => {
    setDownloadingJson(true);
    setError(null);
    try {
      const { blob, filename } = await apiClient.downloadJson(transcriptId);
      if (!mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (jsonRevokeTimerRef.current !== null) {
        window.clearTimeout(jsonRevokeTimerRef.current);
      }
      jsonRevokeTimerRef.current = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        jsonRevokeTimerRef.current = null;
      }, 1000);
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to export JSON file.');
      }
    } finally {
      if (mountedRef.current) setDownloadingJson(false);
    }
  };

  const tabCounts = useMemo(
    () => ({
      requirement: items.filter((i) => i.itemType === 'requirement').length,
      conflict: items.filter((i) => i.itemType === 'conflict').length,
      gap: items.filter((i) => i.itemType === 'gap').length,
      user_story: items.filter((i) => i.itemType === 'user_story').length,
      open_question: items.filter((i) => i.itemType === 'open_question').length,
      stakeholder: items.filter((i) => i.itemType === 'stakeholder').length,
    }),
    [items],
  );

  const requirementCategoryCounts = useMemo(() => {
    const reqs = items.filter((i) => i.itemType === 'requirement');
    return {
      all: reqs.length,
      functional: reqs.filter((r) => (r.itemData as RequirementData).category === 'functional').length,
      non_functional: reqs.filter((r) => (r.itemData as RequirementData).category === 'non_functional').length,
      compliance: reqs.filter((r) => (r.itemData as RequirementData).category === 'compliance').length,
    };
  }, [items]);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (item.itemType !== activeTab) return false;
      if (statusFilter !== 'all' && item.reviewStatus !== statusFilter) return false;
      if (
        activeTab === 'requirement' &&
        categoryFilter !== 'all' &&
        (item.itemData as RequirementData).category !== categoryFilter
      ) {
        return false;
      }
      return true;
    });
  }, [items, activeTab, statusFilter, categoryFilter]);

  const highlightedSet = useMemo(() => new Set(highlightedLines), [highlightedLines]);

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-65px)] bg-[#F4F7FB] dark:bg-[#090D16] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-[#475569] dark:text-[#94A3B8]">
          <Loader2 className="h-5 w-5 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
          <span>Loading Review Workspace...</span>
        </div>
      </div>
    );
  }

  if (!transcript || !project) {
    return (
      <div className="min-h-[calc(100vh-65px)] bg-[#F4F7FB] dark:bg-[#090D16] flex items-center justify-center px-4 sm:px-6">
        <div className="surface-clay max-w-md rounded-2xl p-6 sm:p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[#BE123C] dark:text-[#FDA4AF]" />
          <h1 className="mt-4 font-display text-xl font-bold">Unable to load transcript</h1>
          <p className="mt-2 text-sm text-[#475569] dark:text-[#94A3B8]">
            {error || 'The requested transcript could not be retrieved.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'projects' })}
            className="btn-3d-primary mt-6 min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
          >
            Back to Projects
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-[calc(100vh-62px)] bg-[#F4F7FB] dark:bg-[#090D16]">
      {/* Workspace Toolbar */}
      <div className="border-b border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422] px-3.5 sm:px-6 py-3 shrink-0">
        <div className="mx-auto flex max-w-[1440px] flex-col lg:flex-row lg:items-center lg:justify-between gap-3 lg:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() =>
                onNavigate({ view: 'project-workspace', projectId: project.id })
              }
              aria-label="Back to project workspace"
              className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] hover:bg-[#EEF3F9] dark:hover:bg-[#1B2640] shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                <span className="truncate">{project.name}</span>
                <span aria-hidden="true">/</span>
                <span className="tabular-nums text-[#0284C7] dark:text-[#38BDF8] shrink-0">
                  {transcript.lineCount} lines
                </span>
              </div>
              <h1 className="font-display text-base sm:text-lg font-bold truncate text-[#0F172A] dark:text-[#F1F5F9]">
                {transcript.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0 sm:flex-wrap w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setShowAskAgent(true)}
              className="btn-3d-secondary inline-flex min-h-[40px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer border-[#4F46E5]/30 dark:border-[#6366F1]/40"
            >
              <Bot className="h-3.5 w-3.5 text-[#4F46E5] dark:text-[#A5B4FC]" />
              <span>Ask AI Agent</span>
            </button>

            <button
              type="button"
              disabled={loadingSummary}
              onClick={() => void handleGenerateSummary()}
              className="btn-3d-secondary inline-flex min-h-[40px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {loadingSummary ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
              )}
              <span>Executive Brief</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate({ view: 'processing', transcriptId: transcript.id })}
              className="btn-3d-secondary inline-flex min-h-[40px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Re-extract</span>
            </button>

            <button
              type="button"
              disabled={downloadingJson}
              onClick={() => void handleDownloadJson()}
              className="btn-3d-secondary inline-flex min-h-[40px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {downloadingJson ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
              ) : (
                <FileJson className="h-3.5 w-3.5 text-[#4F46E5] dark:text-[#818CF8]" />
              )}
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="btn-3d-primary inline-flex min-h-[40px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export &amp; Webhook</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Pane Switcher */}
      <div className="lg:hidden sticky top-[57px] z-20 border-b border-[var(--border-hairline)] bg-[#FFFFFF]/95 dark:bg-[#0E1422]/95 backdrop-blur-md px-3.5 py-2 shrink-0">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-1 text-xs">
          <button
            type="button"
            onClick={() => setMobilePane('items')}
            className={`min-h-[36px] rounded-lg px-2.5 py-1.5 font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
              mobilePane === 'items'
                ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                : 'text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            Review Items ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('transcript')}
            className={`min-h-[36px] rounded-lg px-2.5 py-1.5 font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
              mobilePane === 'transcript'
                ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                : 'text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            Transcript ({transcript.lineCount}L)
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="border-b border-[#F43F5E]/40 bg-[#FFE4E6]/80 dark:bg-[#3B1D2A]/85 px-3.5 sm:px-6 py-2.5 text-sm text-[#BE123C] dark:text-[#FDA4AF] flex items-center justify-between gap-4"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-xs underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {summaryData && (
        <div className="border-b border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] px-3.5 sm:px-6 py-4 shrink-0">
          <div className="mx-auto max-w-[1440px] space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-display text-sm font-bold">Executive Readiness Brief</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[#0284C7] dark:text-[#38BDF8]">
                  Readiness Synthesis
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSummaryData(null)}
                className="text-xs text-[#475569] dark:text-[#94A3B8] hover:underline"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <div className="surface-neu rounded-xl p-3.5 space-y-1.5">
                <p className="font-semibold">Summary &amp; Readiness</p>
                <p className="leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  {summaryData.summary.executiveSummary}
                </p>
                <p className="pt-1 font-medium text-[#0284C7] dark:text-[#38BDF8]">
                  {summaryData.summary.readinessAssessment}
                </p>
              </div>
              <div className="surface-neu rounded-xl p-3.5 space-y-1.5">
                <p className="font-semibold">Key Risks &amp; Ambiguities</p>
                <ul className="list-disc pl-4 space-y-1 text-[#475569] dark:text-[#94A3B8]">
                  {summaryData.summary.keyRisks.map((risk, idx) => (
                    <li key={idx}>{risk}</li>
                  ))}
                </ul>
              </div>
              <div className="surface-neu rounded-xl p-3.5 space-y-1.5">
                <p className="font-semibold">Recommended Next Steps</p>
                <ul className="list-disc pl-4 space-y-1 text-[#475569] dark:text-[#94A3B8]">
                  {summaryData.summary.recommendedNextSteps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Split-Pane Review Workspace */}
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 lg:grid-cols-12 lg:items-start">
        {/* Left Panel: Numbered Source Transcript */}
        <section
          aria-label="Original transcript"
          className={`${
            mobilePane === 'transcript' ? 'flex' : 'hidden'
          } lg:flex lg:col-span-5 flex-col border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422] lg:sticky lg:top-[62px] lg:max-h-[calc(100vh-62px)]`}
        >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3 shrink-0 bg-[#EEF3F9]/80 dark:bg-[#0C1220]">
            <h2 className="font-display text-sm font-semibold">Source Transcript</h2>
            {highlightedLines.length > 0 ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono text-[#0284C7] dark:text-[#38BDF8] tabular-nums">
                  Highlighting {highlightedLines.map((l) => `L${l}`).join(', ')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setHighlightedLines([]);
                    setActiveItemId(null);
                  }}
                  className="text-[#475569] dark:text-[#94A3B8] hover:underline"
                >
                  Clear
                </button>
              </div>
            ) : (
              <span className="text-xs text-[#475569] dark:text-[#94A3B8]">
                Click any L-reference to highlight
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 font-mono text-xs leading-relaxed">
            {lines.map((line) => {
              const isHighlighted = highlightedSet.has(line.lineNumber);
              return (
                <div
                  key={line.lineNumber}
                  ref={(el) => {
                    lineRefs.current[line.lineNumber] = el;
                  }}
                  className={`flex gap-2.5 sm:gap-3 rounded-lg px-2 sm:px-2.5 py-1.5 transition-colors ${
                    isHighlighted
                      ? 'bg-[#E0F2FE] dark:bg-[#122B42] border-l-2 border-[#0284C7] dark:border-[#38BDF8] text-[#0F172A] dark:text-[#F1F5F9] font-medium'
                      : 'hover:bg-[#EEF3F9] dark:hover:bg-[#172138]/80'
                  }`}
                >
                  <span
                    className={`w-8 sm:w-10 shrink-0 select-none text-right tabular-nums ${
                      isHighlighted
                        ? 'text-[#0284C7] dark:text-[#38BDF8] font-semibold'
                        : 'text-[#475569] dark:text-[#94A3B8]'
                    }`}
                  >
                    L{line.lineNumber}
                  </span>
                  <span className="whitespace-pre-wrap break-words flex-1">
                    {line.text || ' '}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Panel: Extracted Results & Human Review */}
        <section
          aria-label="Extracted requirements and review"
          className={`${
            mobilePane === 'items' ? 'flex' : 'hidden'
          } lg:flex lg:col-span-7 flex-col bg-[#F4F7FB] dark:bg-[#090D16]`}
        >
          {/* Tabs + Status & Auto-Tag Category Filter */}
          <div className="border-b border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422] px-3.5 sm:px-5 pt-3 pb-3 shrink-0 space-y-2.5 sm:space-y-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar lg:flex-wrap rounded-xl bg-[#EEF3F9] dark:bg-[#0C1220] p-1 border border-[var(--border-hairline)]">
              {(
                [
                  { id: 'requirement', label: 'Requirements', count: tabCounts.requirement },
                  { id: 'conflict', label: 'Conflicts', count: tabCounts.conflict },
                  { id: 'gap', label: 'Gap Analysis', count: tabCounts.gap },
                  { id: 'user_story', label: 'User Stories', count: tabCounts.user_story },
                  { id: 'open_question', label: 'Open Questions', count: tabCounts.open_question },
                  { id: 'stakeholder', label: 'Stakeholders', count: tabCounts.stakeholder },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                const isAlertTab = tab.id === 'conflict' && tab.count > 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[38px] shrink-0 lg:flex-1 lg:min-w-[110px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                      active
                        ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm border border-[#4F46E5]/20 dark:border-[#38BDF8]/30'
                        : isAlertTab
                          ? 'text-[#BE123C] dark:text-[#FDA4AF] hover:bg-[#FFE4E6]/60 dark:hover:bg-[#3B1D2A]/60'
                          : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
            </div>

            {activeTab === 'requirement' && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar lg:flex-wrap text-xs pb-0.5 lg:pb-0">
                <span className="text-[#475569] dark:text-[#94A3B8] font-medium mr-1 shrink-0 whitespace-nowrap">
                  Auto-Tag:
                </span>
                {(
                  [
                    { id: 'all', label: `All (${requirementCategoryCounts.all})` },
                    { id: 'functional', label: `Functional (${requirementCategoryCounts.functional})` },
                    { id: 'non_functional', label: `Non-Functional (${requirementCategoryCounts.non_functional})` },
                    { id: 'compliance', label: `Compliance (${requirementCategoryCounts.compliance})` },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`min-h-[34px] sm:min-h-0 shrink-0 rounded-lg px-2.5 py-1.5 sm:py-1 font-medium transition-colors whitespace-nowrap tabular-nums ${
                      categoryFilter === cat.id
                        ? 'bg-[#E0F2FE] dark:bg-[#122B42] text-[#0284C7] dark:text-[#38BDF8] border border-[#0284C7]/25 dark:border-[#38BDF8]/30'
                        : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#EEF3F9] dark:hover:bg-[#172138]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar lg:flex-wrap min-w-0">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'approved', label: 'Approved' },
                    { id: 'unverified', label: 'Unverified' },
                    { id: 'rejected', label: 'Rejected' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`min-h-[34px] sm:min-h-0 shrink-0 rounded-lg px-2.5 py-1.5 sm:py-1 font-medium transition-colors whitespace-nowrap ${
                      statusFilter === f.id
                        ? 'bg-[#EEF2FF] dark:bg-[#1A2544] text-[#4F46E5] dark:text-[#A5B4FC] border border-[#4F46E5]/25 dark:border-[#6366F1]/35'
                        : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#EEF3F9] dark:hover:bg-[#172138]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <span className="text-[#475569] dark:text-[#94A3B8] tabular-nums shrink-0 whitespace-nowrap">
                {visibleItems.length} items
              </span>
            </div>
          </div>

          {/* Extracted Item Cards */}
          <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
            {visibleItems.length === 0 ? (
              <div className="surface-clay rounded-2xl p-8 sm:p-10 text-center">
                <p className="font-display text-base font-semibold">No items in this view</p>
                <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                  No extracted artifacts match the selected category and review filter.
                </p>
              </div>
            ) : (
              visibleItems.map((item) => {
                const isEditing = editingItemId === item.id;
                const isSaving = savingItemId === item.id;
                const isSelectedSource = activeItemId === item.id;

                return (
                  <article
                    key={item.id}
                    className={`surface-clay rounded-2xl p-4 sm:p-5 transition-colors ${
                      isSelectedSource
                        ? 'ring-2 ring-[#4F46E5]/55 dark:ring-[#38BDF8]/55 border-[#4F46E5]/40 dark:border-[#38BDF8]/50'
                        : ''
                    }`}
                  >
                    {/* Card Header Metadata */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#0284C7] dark:text-[#38BDF8] tabular-nums">
                          {item.displayCode}
                        </span>
                        {item.itemType === 'requirement' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                (item.itemData as RequirementData).category === 'compliance'
                                  ? 'font-semibold text-[#4F46E5] dark:text-[#A5B4FC]'
                                  : 'text-[#475569] dark:text-[#94A3B8]'
                              }
                            >
                              {formatCategoryLabel((item.itemData as RequirementData).category)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize text-[#475569] dark:text-[#94A3B8]">
                              Priority: {(item.itemData as RequirementData).priority}
                            </span>
                            {(item.itemData as RequirementData).stakeholder && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#475569] dark:text-[#94A3B8]">
                                  {(item.itemData as RequirementData).stakeholder}
                                </span>
                              </>
                            )}
                          </>
                        )}
                        {item.itemType === 'conflict' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#BE123C] dark:text-[#FDA4AF]">
                              {formatConflictTypeLabel((item.itemData as ConflictData).conflictType)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#475569] dark:text-[#94A3B8]">
                              {item.reviewStatus === 'approved' ? 'Resolved' : 'Unresolved'}
                            </span>
                          </>
                        )}
                        {item.itemType === 'gap' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#475569] dark:text-[#94A3B8]">
                              {(item.itemData as GapData).area}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                (item.itemData as GapData).gapType === 'missing_info'
                                  ? 'font-semibold text-[#B45309] dark:text-[#FBBF24]'
                                  : 'font-semibold text-[#0284C7] dark:text-[#38BDF8]'
                              }
                            >
                              {(item.itemData as GapData).gapType === 'missing_info'
                                ? 'Explicitly Missing'
                                : 'Inferred Suggestion'}
                            </span>
                          </>
                        )}
                        {item.itemType === 'open_question' &&
                          Boolean((item.itemData as OpenQuestionData).relatedCode) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[#475569] dark:text-[#94A3B8]">
                                Related: {(item.itemData as OpenQuestionData).relatedCode}
                              </span>
                            </>
                          )}
                        {item.itemType === 'stakeholder' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize text-[#475569] dark:text-[#94A3B8]">
                              Influence: {(item.itemData as StakeholderData).influence}
                            </span>
                          </>
                        )}
                      </div>

                      <StatusLabel status={item.reviewStatus} />
                    </div>

                    {/* Card Body or Inline Editor */}
                    {isEditing ? (
                      <div className="mt-4 space-y-4">
                        {editError && (
                          <p className="text-xs font-medium text-[#BE123C] dark:text-[#FDA4AF]">
                            {editError}
                          </p>
                        )}

                        {item.itemType === 'requirement' && (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-xs font-medium mb-1">Category</label>
                                <select
                                  value={String(editDraft.category || 'functional')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      category: e.target.value as RequirementCategory,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                                >
                                  <option value="functional">Functional</option>
                                  <option value="non_functional">Non-Functional</option>
                                  <option value="compliance">Compliance</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-medium mb-1">Priority</label>
                                <select
                                  value={String(editDraft.priority || 'unspecified')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      priority: e.target.value as PriorityLevel,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                                >
                                  <option value="high">High</option>
                                  <option value="medium">Medium</option>
                                  <option value="low">Low</option>
                                  <option value="unspecified">Unspecified</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-medium mb-1">Stakeholder</label>
                                <input
                                  type="text"
                                  value={String(editDraft.stakeholder || '')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({ ...d, stakeholder: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">Title</label>
                              <input
                                type="text"
                                value={String(editDraft.title || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, title: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">Description</label>
                              <textarea
                                rows={3}
                                value={String(editDraft.description || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, description: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3 text-sm"
                              />
                            </div>
                          </>
                        )}

                        {item.itemType === 'conflict' && (
                          <>
                            <div>
                              <label className="block text-xs font-medium mb-1">Conflict Title</label>
                              <input
                                type="text"
                                value={String(editDraft.title || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, title: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                              />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium mb-1">
                                  Statement A ({String(editDraft.stakeholderA || '')})
                                </label>
                                <textarea
                                  rows={2}
                                  value={String(editDraft.statementA || '')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({ ...d, statementA: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-2.5 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium mb-1">
                                  Statement B ({String(editDraft.stakeholderB || '')})
                                </label>
                                <textarea
                                  rows={2}
                                  value={String(editDraft.statementB || '')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({ ...d, statementB: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-2.5 text-xs"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">Explanation</label>
                              <textarea
                                rows={2}
                                value={String(editDraft.explanation || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, explanation: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-2.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">
                                Clarification Question
                              </label>
                              <textarea
                                rows={2}
                                value={String(editDraft.clarificationQuestion || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    clarificationQuestion: e.target.value,
                                  }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-2.5 text-xs"
                              />
                            </div>
                          </>
                        )}

                        {item.itemType === 'gap' && (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium mb-1">Area</label>
                                <input
                                  type="text"
                                  value={String(editDraft.area || '')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({ ...d, area: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium mb-1">Gap Type</label>
                                <select
                                  value={String(editDraft.gapType || 'missing_info')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      gapType: e.target.value as GapType,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                                >
                                  <option value="missing_info">Explicitly Missing</option>
                                  <option value="inferred_suggestion">Inferred Suggestion</option>
                                </select>
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">Title</label>
                              <input
                                type="text"
                                value={String(editDraft.title || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, title: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">Description</label>
                              <textarea
                                rows={2}
                                value={String(editDraft.description || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, description: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-2.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">Recommendation</label>
                              <textarea
                                rows={2}
                                value={String(editDraft.suggestion || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, suggestion: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-2.5 text-xs"
                              />
                            </div>
                          </>
                        )}

                        {item.itemType === 'user_story' && (
                          <>
                            <div>
                              <label className="block text-xs font-medium mb-1">User Story</label>
                              <textarea
                                rows={2}
                                value={String(editDraft.story || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, story: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">
                                Acceptance Criteria (one per line)
                              </label>
                              <textarea
                                rows={4}
                                value={
                                  Array.isArray(editDraft.acceptanceCriteria)
                                    ? editDraft.acceptanceCriteria.join('\n')
                                    : ''
                                }
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    acceptanceCriteria: e.target.value
                                      .split('\n')
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3 text-xs"
                              />
                            </div>
                          </>
                        )}

                        {item.itemType === 'open_question' && (
                          <>
                            <div>
                              <label className="block text-xs font-medium mb-1">Question</label>
                              <textarea
                                rows={2}
                                value={String(editDraft.question || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, question: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">
                                Ambiguity Reason
                              </label>
                              <textarea
                                rows={2}
                                value={String(editDraft.ambiguityReason || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    ambiguityReason: e.target.value,
                                  }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3 text-xs"
                              />
                            </div>
                          </>
                        )}

                        {item.itemType === 'stakeholder' && (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium mb-1">
                                  Name or Role
                                </label>
                                <input
                                  type="text"
                                  value={String(editDraft.nameOrRole || '')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({ ...d, nameOrRole: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium mb-1">Influence</label>
                                <select
                                  value={String(editDraft.influence || 'unspecified')}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      influence: e.target.value as PriorityLevel,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-xs"
                                >
                                  <option value="high">High</option>
                                  <option value="medium">Medium</option>
                                  <option value="low">Low</option>
                                  <option value="unspecified">Unspecified</option>
                                </select>
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-medium mb-1">Interest</label>
                              <textarea
                                rows={2}
                                value={String(editDraft.interest || '')}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, interest: e.target.value }))
                                }
                                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3 text-sm"
                              />
                            </div>
                          </>
                        )}

                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Source Lines (comma-separated, e.g. L2, L5)
                          </label>
                          <input
                            type="text"
                            value={editSourceLinesText}
                            onChange={(e) => setEditSourceLinesText(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 font-mono text-xs"
                          />
                        </div>

                        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setEditingItemId(null)}
                            className="btn-3d-secondary w-full sm:w-auto min-h-[42px] sm:min-h-0 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleSaveEdit(item)}
                            className="btn-3d-primary inline-flex w-full sm:w-auto min-h-[42px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer"
                          >
                            {isSaving ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Save className="h-3.5 w-3.5" />
                            )}
                            <span>Save Changes</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3.5 space-y-3">
                        {item.itemType === 'requirement' && (
                          <div className="space-y-1.5">
                            {(item.itemData as RequirementData).title && (
                              <h3 className="text-sm font-semibold">
                                {(item.itemData as RequirementData).title}
                              </h3>
                            )}
                            <p className="text-sm leading-relaxed text-[#0F172A] dark:text-[#F1F5F9]">
                              {(item.itemData as RequirementData).description}
                            </p>
                          </div>
                        )}

                        {item.itemType === 'conflict' && (() => {
                          const c = item.itemData as ConflictData;
                          return (
                            <div className="space-y-3">
                              <h3 className="text-sm font-semibold text-[#BE123C] dark:text-[#FDA4AF]">
                                {c.title}
                              </h3>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="rounded-xl border border-[#F43F5E]/35 bg-[#FFE4E6]/50 dark:bg-[#3B1D2A]/70 p-3 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold">{c.stakeholderA}</span>
                                    <div className="flex flex-wrap items-center gap-1">
                                      {(c.statementALines || []).map((ln) => (
                                        <button
                                          key={`a-${ln}`}
                                          type="button"
                                          onClick={() =>
                                            jumpToSourceLines(item.sourceLines, ln, item.id)
                                          }
                                          className="min-h-[32px] sm:min-h-0 rounded border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8] tabular-nums cursor-pointer"
                                        >
                                          L{ln}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                  <p className="text-xs leading-relaxed">{c.statementA}</p>
                                </div>

                                <div className="rounded-xl border border-[#F43F5E]/35 bg-[#FFE4E6]/50 dark:bg-[#3B1D2A]/70 p-3 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold">{c.stakeholderB}</span>
                                    <div className="flex flex-wrap items-center gap-1">
                                      {(c.statementBLines || []).map((ln) => (
                                        <button
                                          key={`b-${ln}`}
                                          type="button"
                                          onClick={() =>
                                            jumpToSourceLines(item.sourceLines, ln, item.id)
                                          }
                                          className="min-h-[32px] sm:min-h-0 rounded border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8] tabular-nums cursor-pointer"
                                        >
                                          L{ln}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                  <p className="text-xs leading-relaxed">{c.statementB}</p>
                                </div>
                              </div>

                              <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                                  Contradiction:{' '}
                                </span>
                                {c.explanation}
                              </p>

                              <div className="surface-neu rounded-xl p-3 text-xs leading-relaxed">
                                <span className="font-semibold">Suggested Clarification: </span>
                                {c.clarificationQuestion}
                              </div>
                            </div>
                          );
                        })()}

                        {item.itemType === 'gap' && (() => {
                          const g = item.itemData as GapData;
                          return (
                            <div className="space-y-2">
                              <h3 className="text-sm font-semibold">{g.title}</h3>
                              <p className="text-xs leading-relaxed">{g.description}</p>
                              <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                                  Impact:{' '}
                                </span>
                                {g.impact}
                              </p>
                              <div className="surface-neu rounded-xl p-3 text-xs leading-relaxed">
                                <span className="font-semibold">
                                  {g.gapType === 'inferred_suggestion'
                                    ? 'Inferred Suggestion: '
                                    : 'Clarification Needed: '}
                                </span>
                                {g.suggestion}
                              </div>
                            </div>
                          );
                        })()}

                        {item.itemType === 'user_story' && (
                          <div className="space-y-2.5">
                            <p className="text-sm font-medium leading-relaxed">
                              {(item.itemData as UserStoryData).story}
                            </p>
                            {Array.isArray((item.itemData as UserStoryData).relatedRequirementCodes) &&
                              (item.itemData as UserStoryData).relatedRequirementCodes!.length >
                                0 && (
                                <p className="font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
                                  Linked Requirements:{' '}
                                  {(item.itemData as UserStoryData).relatedRequirementCodes!.join(
                                    ', ',
                                  )}
                                </p>
                              )}
                            <div className="surface-neu rounded-xl p-3.5">
                              <p className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1.5">
                                Acceptance Criteria
                              </p>
                              <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed">
                                {(item.itemData as UserStoryData).acceptanceCriteria.map(
                                  (ac, idx) => (
                                    <li key={idx}>{ac}</li>
                                  ),
                                )}
                              </ul>
                            </div>
                          </div>
                        )}

                        {item.itemType === 'open_question' && (
                          <div className="space-y-1.5">
                            <p className="text-sm font-medium leading-relaxed">
                              {(item.itemData as OpenQuestionData).question}
                            </p>
                            <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                              Ambiguity: {(item.itemData as OpenQuestionData).ambiguityReason}
                            </p>
                          </div>
                        )}

                        {item.itemType === 'stakeholder' && (() => {
                          const sh = item.itemData as StakeholderData;
                          return (
                            <div className="space-y-2">
                              <p className="text-sm font-semibold">{sh.nameOrRole}</p>
                              <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                                Interest: {sh.interest}
                              </p>
                              {Array.isArray(sh.statements) && sh.statements.length > 0 && (
                                <ul className="list-disc pl-4 space-y-0.5 text-xs text-[#475569] dark:text-[#94A3B8]">
                                  {sh.statements.map((st, idx) => (
                                    <li key={idx}>{st}</li>
                                  ))}
                                </ul>
                              )}
                              {((Array.isArray(sh.relatedRequirements) &&
                                sh.relatedRequirements.length > 0) ||
                                (Array.isArray(sh.conflicts) && sh.conflicts.length > 0)) && (
                                <div className="flex flex-wrap gap-3 font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
                                  {sh.relatedRequirements && sh.relatedRequirements.length > 0 && (
                                    <span>Reqs: {sh.relatedRequirements.join(', ')}</span>
                                  )}
                                  {sh.conflicts && sh.conflicts.length > 0 && (
                                    <span className="text-[#BE123C] dark:text-[#FDA4AF]">
                                      Conflicts: {sh.conflicts.join(', ')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Source Line References & Review Action Bar */}
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.sourceLines.length === 0 ? (
                              <span className="text-xs text-[#B45309] dark:text-[#FBBF24]">
                                No verified source line — inspect &amp; edit before approving
                              </span>
                            ) : (
                              <>
                                <span className="text-xs text-[#475569] dark:text-[#94A3B8] mr-1">
                                  Source:
                                </span>
                                {item.sourceLines.map((lineNum) => (
                                  <button
                                    key={lineNum}
                                    type="button"
                                    onClick={() =>
                                      jumpToSourceLines(item.sourceLines, lineNum, item.id)
                                    }
                                    className="min-h-[32px] sm:min-h-0 rounded-md border border-[#0284C7]/25 dark:border-[#38BDF8]/30 bg-[#E0F2FE] dark:bg-[#122B42] px-2.5 py-1 sm:px-2 sm:py-0.5 font-mono text-xs font-medium text-[#0284C7] dark:text-[#38BDF8] hover:bg-[#E0E7FF] dark:hover:bg-[#1A2544] transition-colors tabular-nums cursor-pointer"
                                  >
                                    L{lineNum}
                                  </button>
                                ))}
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void handleSetReviewStatus(item, 'approved')}
                              className={`flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                                item.reviewStatus === 'approved'
                                  ? 'bg-[#D1FAE5] dark:bg-[#11302A] text-[#059669] dark:text-[#34D399]'
                                  : 'border border-[var(--border-hairline)] hover:bg-[#D1FAE5]/60 dark:hover:bg-[#11302A]/80'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </button>

                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void handleSetReviewStatus(item, 'rejected')}
                              className={`flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                                item.reviewStatus === 'rejected'
                                  ? 'bg-[#FFE4E6] dark:bg-[#3B1D2A] text-[#BE123C] dark:text-[#FDA4AF]'
                                  : 'border border-[var(--border-hairline)] hover:bg-[#FFE4E6]/60 dark:hover:bg-[#3B1D2A]/80'
                              }`}
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Reject</span>
                            </button>

                            {(item.reviewStatus === 'approved' ||
                              item.reviewStatus === 'rejected') && (
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleSetReviewStatus(item, 'pending')}
                                className="flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold hover:bg-[#FEF3C7]/70 dark:hover:bg-[#362B16]/70 transition-colors cursor-pointer"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Reopen</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => startEditing(item)}
                              className="flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold hover:bg-[#EEF3F9] dark:hover:bg-[#1B2640] transition-colors cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Mobile Source Evidence Bottom Sheet */}
      {mobileSourceSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Source transcript evidence"
          className="fixed inset-0 z-50 lg:hidden flex items-end bg-black/55 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileSourceSheetOpen(false);
          }}
        >
          <div className="w-full rounded-t-3xl border-t border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422] shadow-2xl flex flex-col max-h-[82dvh] pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="pt-2.5 pb-1 shrink-0">
              <div
                className="mx-auto h-1.5 w-10 rounded-full bg-[#CBD5E1] dark:bg-[#334155]"
                aria-hidden="true"
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5 shrink-0">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold truncate">Source Evidence</p>
                {highlightedLines.length > 0 && (
                  <p className="font-mono text-[11px] text-[#0284C7] dark:text-[#38BDF8] tabular-nums truncate">
                    Highlighted: {highlightedLines.map((l) => `L${l}`).join(', ')}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobileSourceSheetOpen(false);
                    setMobilePane('transcript');
                  }}
                  className="btn-3d-secondary min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Full Transcript
                </button>
                <button
                  type="button"
                  onClick={() => setMobileSourceSheetOpen(false)}
                  aria-label="Close source evidence"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-hairline)] hover:bg-[#EEF3F9] dark:hover:bg-[#1B2640] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed">
              {lines.map((line) => {
                const isHighlighted = highlightedSet.has(line.lineNumber);
                return (
                  <div
                    key={line.lineNumber}
                    ref={(el) => {
                      mobileSheetLineRefs.current[line.lineNumber] = el;
                    }}
                    className={`flex gap-2.5 rounded-lg px-2 py-1.5 transition-colors ${
                      isHighlighted
                        ? 'bg-[#E0F2FE] dark:bg-[#122B42] border-l-2 border-[#0284C7] dark:border-[#38BDF8] text-[#0F172A] dark:text-[#F1F5F9] font-medium'
                        : ''
                    }`}
                  >
                    <span
                      className={`w-8 shrink-0 select-none text-right tabular-nums ${
                        isHighlighted
                          ? 'text-[#0284C7] dark:text-[#38BDF8] font-semibold'
                          : 'text-[#475569] dark:text-[#94A3B8]'
                      }`}
                    >
                      L{line.lineNumber}
                    </span>
                    <span className="whitespace-pre-wrap break-words flex-1">
                      {line.text || ' '}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showExportModal && (
        <ExportModal
          project={project}
          transcript={transcript}
          items={items}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showAskAgent && (
        <Suspense fallback={null}>
          <AskAgentModal
            isOpen={showAskAgent}
            onClose={() => setShowAskAgent(false)}
            transcript={transcript}
            lines={lines}
            items={items}
            summaryData={summaryData}
            onJumpToTranscriptLine={(targetLines, focusLine) =>
              jumpToSourceLines(targetLines, focusLine, 'agent-jump')
            }
          />
        </Suspense>
      )}
    </div>
  );
}
