import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Network,
  Plus,
  Send,
  ShieldCheck,
  Table2,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSpeechVoice } from '../hooks/useSpeechVoice';
import { apiClient, ApiClientError } from '../lib/apiClient';
import { agentStorage } from '../services/agentStorage';
import type {
  AgentChatSession,
  AgentDocument,
  AgentKnowledgeItem,
  AgentMessage,
  AgentPersona,
  AgentResponseMode,
  ExecutiveSummaryResponse,
  ExtractedItemRecord,
  NumberedLine,
  TranscriptRecord,
} from '../types/reqlens';
import {
  buildAgentSessionMarkdown,
  parseUploadedAgentFile,
  triggerTextDownload,
} from '../utils/pdfParser';
import { sanitizeMultilineText, sanitizePlainText } from '../utils/sanitize';
import { normalizeTranscriptLines } from '../utils/transcript';
import { AgentChartView } from './AgentChartView';
import { AgentMarkdownRenderer } from './AgentMarkdownRenderer';
import { AgentMindmapView } from './AgentMindmapView';
import { AgentVisualImageView } from './AgentVisualImageView';

interface AskAgentModalProps {
  isOpen: boolean;
  onClose: () => void;
  transcript?: TranscriptRecord | null;
  lines?: NumberedLine[];
  items?: ExtractedItemRecord[];
  summaryData?: ExecutiveSummaryResponse | null;
  onJumpToTranscriptLine?: (targetLines: number[], focusLine: number) => void;
}

type RightTab = 'chats' | 'sources' | 'knowledge';

function makeLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AskAgentModal({
  isOpen,
  onClose,
  transcript = null,
  lines = [],
  items = [],
  summaryData = null,
  onJumpToTranscriptLine,
}: AskAgentModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const trainingFileInputRef = useRef<HTMLInputElement | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const generalWorkspaceDoc: AgentDocument = useMemo(
    () => ({
      id: 'general-workspace',
      title: 'General AI Workspace',
      kind: 'summary',
      lineCount: 0,
      lines: [],
      createdAt: new Date(0).toISOString(),
    }),
    [],
  );

  const transcriptDoc: AgentDocument | null = useMemo(
    () =>
      transcript
        ? {
            id: `tx-${transcript.id}`,
            transcriptId: transcript.id,
            title: transcript.title,
            kind: 'transcript',
            lineCount: lines.length,
            lines,
            createdAt: transcript.createdAt,
          }
        : null,
    [lines, transcript],
  );

  const defaultDocId = transcriptDoc?.id ?? generalWorkspaceDoc.id;

  const [savedDocuments, setSavedDocuments] = useState<AgentDocument[]>([]);
  const [savedChats, setSavedChats] = useState<AgentChatSession[]>([]);
  const [knowledgeItems, setKnowledgeItems] = useState<AgentKnowledgeItem[]>([]);

  const [activeDocId, setActiveDocId] = useState<string>(defaultDocId);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<RightTab>('chats');
  const [mobilePane, setMobilePane] = useState<'chat' | 'library'>('chat');

  const [question, setQuestion] = useState('');
  const [responseMode, setResponseMode] = useState<AgentResponseMode>('auto');
  const [persona, setPersona] = useState<AgentPersona>('general_pro');
  const [customInstructions, setCustomInstructions] = useState('');
  const [trainingSavedNotice, setTrainingSavedNotice] = useState(false);

  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);

  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');

  const [showSourceLinesPreview, setShowSourceLinesPreview] = useState(false);
  const [previewHighlightLines, setPreviewHighlightLines] = useState<number[]>([]);

  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState('Domain Rule');
  const [kbContent, setKbContent] = useState('');

  const [customDocExtractedSummary, setCustomDocExtractedSummary] = useState<
    Record<string, string[]>
  >({});

  const appendDictatedText = useCallback((spoken: string) => {
    setQuestion((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
  }, []);

  const {
    sttSupported,
    ttsSupported,
    isListening,
    interimText,
    voiceError,
    speakingId,
    startListening,
    stopListening,
    speakMessage,
    stopSpeaking,
    clearVoiceError,
  } = useSpeechVoice(appendDictatedText);

  useEffect(() => {
    if (!isOpen) {
      stopListening();
      stopSpeaking();
      return;
    }

    let cancelled = false;
    (async () => {
      const [chats, docs, kb, profile] = await Promise.all([
        agentStorage.listChats(),
        agentStorage.listDocuments(),
        agentStorage.listKnowledge(),
        agentStorage.getTrainingProfile(),
      ]);
      if (cancelled) return;
      setSavedChats(chats);
      setSavedDocuments(docs);
      setKnowledgeItems(kb);
      setPersona(profile.persona);
      setCustomInstructions(profile.customInstructions);

      if (transcript?.id) {
        const matchingChat = chats.find((c) => c.transcriptId === transcript.id);
        if (matchingChat && !activeChatId) {
          setActiveChatId(matchingChat.id);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeChatId, isOpen, stopListening, stopSpeaking, transcript?.id]);

  useEffect(() => {
    setActiveDocId(defaultDocId);
  }, [defaultDocId]);

  const allDocuments = useMemo(
    () =>
      transcriptDoc
        ? [transcriptDoc, ...savedDocuments, generalWorkspaceDoc]
        : [generalWorkspaceDoc, ...savedDocuments],
    [generalWorkspaceDoc, savedDocuments, transcriptDoc],
  );

  const activeDocument = useMemo(
    () => allDocuments.find((d) => d.id === activeDocId) ?? transcriptDoc ?? generalWorkspaceDoc,
    [activeDocId, allDocuments, generalWorkspaceDoc, transcriptDoc],
  );

  const activeChat = useMemo(
    () => savedChats.find((c) => c.id === activeChatId) ?? null,
    [activeChatId, savedChats],
  );

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages.length, asking]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const activeExtractedSummary = useMemo(() => {
    if (transcriptDoc && activeDocument.id === transcriptDoc.id) {
      const linesSummary = items.map((item) => {
        const refs =
          item.sourceLines.length > 0
            ? item.sourceLines.map((n) => `L${n}`).join(',')
            : 'unverified';
        return `${item.displayCode} [${item.itemType} | ${item.reviewStatus} | ${refs}]: ${JSON.stringify(item.itemData)}`;
      });
      if (summaryData) {
        linesSummary.unshift(
          `EXECUTIVE_BRIEF: ${summaryData.summary.executiveSummary} Readiness: ${summaryData.summary.readinessAssessment}`,
        );
      }
      return linesSummary;
    }
    return customDocExtractedSummary[activeDocument.id] ?? [];
  }, [activeDocument.id, customDocExtractedSummary, items, summaryData, transcriptDoc]);

  const handleUploadFile = async (file: File) => {
    setParsingFile(true);
    setAgentError(null);
    try {
      const parsed = await parseUploadedAgentFile(file);
      const doc: AgentDocument = {
        id: makeLocalId('doc'),
        title: parsed.title,
        kind: parsed.kind,
        fileName: parsed.fileName,
        lineCount: parsed.lines.length,
        lines: parsed.lines,
        createdAt: new Date().toISOString(),
      };
      await agentStorage.saveDocument(doc);
      setSavedDocuments((prev) => [doc, ...prev]);
      if (parsed.extractedItemsSummary) {
        setCustomDocExtractedSummary((prev) => ({
          ...prev,
          [doc.id]: parsed.extractedItemsSummary!,
        }));
      }
      setActiveDocId(doc.id);
      setRightTab('sources');
      if (parsed.truncated) {
        setAgentError(
          `Loaded the first ${parsed.lines.length} numbered lines from "${parsed.fileName}" for fast grounded analysis.`,
        );
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Failed to parse uploaded file.');
    } finally {
      setParsingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleAttachExecutiveSummary = async () => {
    if (!summaryData || !transcript) return;
    const summaryLines = [
      `Executive Summary: ${summaryData.summary.executiveSummary}`,
      `Readiness Assessment: ${summaryData.summary.readinessAssessment}`,
      ...summaryData.summary.keyRisks.map((r, i) => `Risk ${i + 1}: ${r}`),
      ...summaryData.summary.recommendedNextSteps.map((s, i) => `Next Step ${i + 1}: ${s}`),
    ];
    const doc: AgentDocument = {
      id: makeLocalId('sum'),
      title: `${transcript.title} — Executive Summary`,
      kind: 'summary',
      lineCount: summaryLines.length,
      lines: normalizeTranscriptLines(summaryLines.join('\n')),
      createdAt: new Date().toISOString(),
    };
    await agentStorage.saveDocument(doc);
    setSavedDocuments((prev) => [doc, ...prev]);
    setActiveDocId(doc.id);
    setRightTab('sources');
  };

  const handleSavePastedSource = async () => {
    const cleanTitle = sanitizePlainText(pasteTitle || 'Pasted Summary / Notes', 160);
    const cleanBody = sanitizeMultilineText(pasteText, 120_000);
    const numbered = normalizeTranscriptLines(cleanBody).slice(0, 1200);
    if (numbered.length === 0) {
      setAgentError('Paste at least one line of summary or document text.');
      return;
    }
    const doc: AgentDocument = {
      id: makeLocalId('sum'),
      title: cleanTitle,
      kind: 'summary',
      lineCount: numbered.length,
      lines: numbered,
      createdAt: new Date().toISOString(),
    };
    await agentStorage.saveDocument(doc);
    setSavedDocuments((prev) => [doc, ...prev]);
    setActiveDocId(doc.id);
    setShowPasteModal(false);
    setPasteTitle('');
    setPasteText('');
    setRightTab('sources');
  };

  const handleAddKnowledge = async () => {
    const title = sanitizePlainText(kbTitle, 120);
    const category = sanitizePlainText(kbCategory || 'Domain Rule', 60);
    const content = sanitizeMultilineText(kbContent, 2500);
    if (title.length < 2 || content.length < 5) {
      setAgentError('Knowledge title and content are required.');
      return;
    }
    const item: AgentKnowledgeItem = {
      id: makeLocalId('kb'),
      title,
      category,
      content,
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    await agentStorage.saveKnowledge(item);
    setKnowledgeItems((prev) => [item, ...prev]);
    setKbTitle('');
    setKbContent('');
  };

  const handleToggleKnowledge = async (item: AgentKnowledgeItem) => {
    const updated = { ...item, enabled: !item.enabled };
    await agentStorage.saveKnowledge(updated);
    setKnowledgeItems((prev) => prev.map((k) => (k.id === updated.id ? updated : k)));
  };

  const handleDeleteKnowledge = async (id: string) => {
    await agentStorage.deleteKnowledge(id);
    setKnowledgeItems((prev) => prev.filter((k) => k.id !== id));
  };

  const handleSaveTrainingProfile = async (nextPersona?: AgentPersona, nextRules?: string) => {
    const updatedPersona = nextPersona ?? persona;
    const updatedRules = sanitizeMultilineText(nextRules ?? customInstructions, 1500);
    setPersona(updatedPersona);
    setCustomInstructions(updatedRules);
    await agentStorage.saveTrainingProfile({
      persona: updatedPersona,
      customInstructions: updatedRules,
      updatedAt: new Date().toISOString(),
    });
    setTrainingSavedNotice(true);
    window.setTimeout(() => setTrainingSavedNotice(false), 1800);
  };

  const handleUploadTrainingFile = async (file: File) => {
    setParsingFile(true);
    setAgentError(null);
    try {
      const parsed = await parseUploadedAgentFile(file);
      const bodyText = parsed.lines.map((l) => l.text).join('\n').slice(0, 2900);
      if (bodyText.trim().length < 5) {
        throw new Error('Uploaded training file has no readable text.');
      }
      const item: AgentKnowledgeItem = {
        id: makeLocalId('kb'),
        title: parsed.title.slice(0, 115),
        category: `Trained ${parsed.kind.toUpperCase()}`,
        content: bodyText,
        enabled: true,
        createdAt: new Date().toISOString(),
      };
      await agentStorage.saveKnowledge(item);
      setKnowledgeItems((prev) => [item, ...prev]);
      setRightTab('knowledge');
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Failed to parse training file.');
    } finally {
      setParsingFile(false);
      if (trainingFileInputRef.current) {
        trainingFileInputRef.current.value = '';
      }
    }
  };

  const handleDeleteDocument = async (id: string) => {
    await agentStorage.deleteDocument(id);
    setSavedDocuments((prev) => prev.filter((d) => d.id !== id));
    if (activeDocId === id) {
      setActiveDocId(defaultDocId);
    }
  };

  const handleDeleteChat = async (id: string) => {
    await agentStorage.deleteChat(id);
    setSavedChats((prev) => prev.filter((c) => c.id !== id));
    if (activeChatId === id) {
      setActiveChatId(null);
    }
  };

  const handleNewChat = () => {
    stopListening();
    stopSpeaking();
    setActiveChatId(null);
    setQuestion('');
    setResponseMode('auto');
    setAgentError(null);
    setMobilePane('chat');
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      window.setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleJumpToLines = (targetLines: number[]) => {
    if (targetLines.length === 0) return;
    if (transcriptDoc && onJumpToTranscriptLine && activeDocument.id === transcriptDoc.id) {
      onJumpToTranscriptLine(targetLines, targetLines[0]);
      onClose();
    } else if (activeDocument.lines.length > 0) {
      setPreviewHighlightLines(targetLines);
      setShowSourceLinesPreview(true);
    }
  };

  const handleAsk = async (
    overridePrompt?: string,
    includeMindmap = false,
    overrideMode?: AgentResponseMode,
  ) => {
    const promptText = sanitizeMultilineText(overridePrompt ?? question, 4000).trim();
    if (promptText.length < 2 || asking) return;
    const effectiveMode = overrideMode ?? responseMode;

    stopListening();
    setAgentError(null);
    setAsking(true);

    const userMsg: AgentMessage = {
      id: makeLocalId('msg'),
      role: 'user',
      text: promptText,
      citations: [],
      gapsFlagged: [],
      openQuestionsFlagged: [],
      createdAt: new Date().toISOString(),
    };

    const existingSession = activeChat;
    const sessionId = existingSession?.id ?? makeLocalId('chat');
    const priorMessages = existingSession?.messages ?? [];

    const optimisticSession: AgentChatSession = {
      id: sessionId,
      transcriptId: activeDocument.transcriptId,
      documentId: activeDocument.id,
      title: existingSession?.title || promptText.slice(0, 64),
      messages: [...priorMessages, userMsg],
      updatedAt: new Date().toISOString(),
    };

    setSavedChats((prev) => {
      const rest = prev.filter((c) => c.id !== sessionId);
      return [optimisticSession, ...rest];
    });
    setActiveChatId(sessionId);
    if (!overridePrompt) setQuestion('');

    try {
      const enabledKnowledge = knowledgeItems
        .filter((k) => k.enabled)
        .slice(0, 20)
        .map((k) => ({ title: k.title, category: k.category, content: k.content }));

      const res = await apiClient.askAgent({
        question: promptText,
        documentTitle: activeDocument.title,
        lines: activeDocument.lines.slice(0, 1200),
        extractedItemsSummary: activeExtractedSummary.slice(0, 120),
        knowledgeItems: enabledKnowledge,
        history: priorMessages.slice(-12).map((m) => ({
          role: m.role,
          text: m.text.slice(0, 2200),
        })),
        includeMindmap: includeMindmap || effectiveMode === 'mindmap',
        responseMode: effectiveMode,
        persona,
        customInstructions,
      });

      const assistantMsg: AgentMessage = {
        id: makeLocalId('msg'),
        role: 'assistant',
        text: res.answer,
        citations: res.citations,
        gapsFlagged: res.gapsFlagged,
        openQuestionsFlagged: res.openQuestionsFlagged,
        mindmap: res.mindmap,
        visualChart: res.visualChart,
        visualScene: res.visualScene,
        model: res.model,
        createdAt: new Date().toISOString(),
      };

      const finalizedSession: AgentChatSession = {
        ...optimisticSession,
        messages: [...optimisticSession.messages, assistantMsg],
        updatedAt: new Date().toISOString(),
      };

      await agentStorage.saveChat(finalizedSession);
      setSavedChats((prev) => {
        const rest = prev.filter((c) => c.id !== sessionId);
        return [finalizedSession, ...rest];
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Ask AI Agent could not process your request.';
      setAgentError(msg);
      await agentStorage.saveChat(optimisticSession);
    } finally {
      setAsking(false);
    }
  };

  const handleDownloadBrief = () => {
    const markdown = buildAgentSessionMarkdown(activeDocument, activeChat);
    const safeName = activeDocument.title.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'Brief';
    triggerTextDownload(markdown, `${safeName}_ReqLens_Agent_Brief.md`, 'text/markdown;charset=utf-8');
  };

  if (!isOpen) return null;

  const messages = activeChat?.messages ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#090D16]/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ask-agent-title"
    >
      <div className="flex h-[100dvh] sm:h-[92vh] w-full max-w-[1320px] flex-col overflow-hidden rounded-none sm:rounded-2xl border-0 sm:border border-[var(--border-hairline)] bg-[#F4F7FB] dark:bg-[#090D16] shadow-2xl">
        {/* Top Modal Header */}
        <header className="flex items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422] px-3.5 py-2.5 sm:px-5 sm:py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] dark:bg-[#1A2544] text-[#4F46E5] dark:text-[#A5B4FC] shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 id="ask-agent-title" className="font-display text-sm sm:text-base font-bold truncate">
                Ask AI Agent
              </h2>
              <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                <span className="truncate font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                  {activeDocument.title}
                </span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline uppercase font-mono text-[11px] shrink-0">
                  {activeDocument.kind}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-mono text-[#0284C7] dark:text-[#38BDF8] shrink-0">
                  {activeDocument.lineCount}L
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleNewChat}
              className="btn-3d-secondary inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Chat</span>
              <span className="sm:hidden">New</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadBrief}
              className="btn-3d-secondary inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
              <span className="hidden sm:inline">Download Summary</span>
              <span className="sm:hidden">Save</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Ask AI Agent"
              className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] hover:bg-[#EEF3F9] dark:hover:bg-[#1B2640] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Mobile Chat vs Library Switcher */}
        <div className="lg:hidden grid grid-cols-2 gap-1 border-b border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobilePane('chat')}
            className={`min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              mobilePane === 'chat'
                ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                : 'text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            Chat Workspace
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('library')}
            className={`min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
              mobilePane === 'library'
                ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                : 'text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            Chats · Sources · Train ({savedChats.length})
          </button>
        </div>

        {/* Two-Pane Body */}
        <div className="flex flex-1 min-h-0 flex-col lg:grid lg:grid-cols-12 overflow-hidden">
          {/* LEFT PANE: Chat, PDF/Summary Upload, Voice/Text Input, Mindmap */}
          <section
            className={`${
              mobilePane === 'chat' ? 'flex' : 'hidden'
            } lg:flex flex-1 min-h-0 lg:col-span-8 flex-col border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] overflow-hidden`}
          >
            {/* Source Action Bar */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap sm:justify-between border-b border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 sm:px-4 py-2 sm:py-2.5 shrink-0">
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.json,.txt,.md"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadFile(file);
                  }}
                />
                <button
                  type="button"
                  disabled={parsingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[36px] sm:min-h-0 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#172138] px-3 py-1.5 text-xs font-semibold hover:border-[#4F46E5]/45 dark:hover:border-[#6366F1]/50 cursor-pointer whitespace-nowrap"
                >
                  {parsingFile ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
                  ) : (
                    <Upload className="h-3.5 w-3.5 text-[#4F46E5] dark:text-[#818CF8]" />
                  )}
                  <span>Upload PDF / JSON / TXT</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPasteModal((v) => !v)}
                  className="inline-flex min-h-[36px] sm:min-h-0 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#172138] px-3 py-1.5 text-xs font-semibold hover:border-[#0284C7]/45 dark:hover:border-[#38BDF8]/50 cursor-pointer whitespace-nowrap"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                  <span>Paste Summary</span>
                </button>

                {summaryData && (
                  <button
                    type="button"
                    onClick={() => void handleAttachExecutiveSummary()}
                    className="inline-flex min-h-[36px] sm:min-h-0 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#172138] px-3 py-1.5 text-xs font-semibold hover:border-[#0284C7]/45 dark:hover:border-[#38BDF8]/50 cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                    <span>Attach Brief</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label className="sr-only" htmlFor="agent-persona-select">
                  Agent Training Role
                </label>
                <div className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#172138] px-2.5 py-1 text-xs">
                  <Bot className="h-3.5 w-3.5 text-[#4F46E5] dark:text-[#A5B4FC]" />
                  <select
                    id="agent-persona-select"
                    value={persona}
                    onChange={(e) =>
                      void handleSaveTrainingProfile(e.target.value as AgentPersona)
                    }
                    className="bg-transparent font-semibold text-xs focus:outline-none cursor-pointer"
                  >
                    <option value="general_pro">All-Rounder AI (ChatGPT)</option>
                    <option value="architect">System Architect</option>
                    <option value="ba_auditor">Proof &amp; QA Auditor</option>
                    <option value="creative_visual">Visual &amp; Image Studio</option>
                  </select>
                </div>

                {activeDocument.lineCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSourceLinesPreview((v) => !v)}
                    className="min-h-[36px] sm:min-h-0 px-1 text-xs font-medium text-[#0284C7] dark:text-[#38BDF8] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {showSourceLinesPreview
                      ? 'Hide L-Lines'
                      : `Inspect L1–L${activeDocument.lineCount}`}
                  </button>
                )}
              </div>
            </div>

            {/* Optional Paste Summary Inline Panel */}
            {showPasteModal && (
              <div className="border-b border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] p-4 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Attach Pasted Summary or Notes</span>
                  <button
                    type="button"
                    onClick={() => setShowPasteModal(false)}
                    className="text-xs text-[#475569] dark:text-[#94A3B8] hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <input
                  type="text"
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder="Title (e.g., Stakeholder PDF Summary)"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
                <textarea
                  rows={3}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste summary, meeting notes, or requirement lines here..."
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleSavePastedSource()}
                    className="btn-3d-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    Attach as L-Indexed Source
                  </button>
                </div>
              </div>
            )}

            {/* Optional Source Lines Preview */}
            {showSourceLinesPreview && (
              <div className="max-h-48 overflow-y-auto border-b border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422] p-3 font-mono text-[11px] space-y-1 shrink-0">
                {activeDocument.lines.map((line) => {
                  const isHi = previewHighlightLines.includes(line.lineNumber);
                  return (
                    <div
                      key={line.lineNumber}
                      className={`flex gap-2 rounded px-2 py-0.5 ${
                        isHi ? 'bg-[#E0F2FE] dark:bg-[#122B42] font-semibold' : ''
                      }`}
                    >
                      <span className="w-9 shrink-0 text-right text-[#0284C7] dark:text-[#38BDF8] tabular-nums">
                        L{line.lineNumber}
                      </span>
                      <span className="break-words flex-1">{line.text}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Errors */}
            {(agentError || voiceError) && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 border-b border-[#F43F5E]/40 bg-[#FFE4E6]/80 dark:bg-[#3B1D2A]/85 px-4 py-2 text-xs text-[#BE123C] dark:text-[#FDA4AF] shrink-0"
              >
                <span>{agentError || voiceError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setAgentError(null);
                    clearVoiceError();
                  }}
                  className="underline cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Chat Thread */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4">
              {messages.length === 0 ? (
                <div className="surface-clay rounded-2xl p-4 sm:p-6 space-y-4">
                  <div className="space-y-1.5">
                    <h3 className="font-display text-base font-bold">
                      Trained Multi-Modal AI Workspace — Ask Anything
                    </h3>
                    <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                      Ask in English, Hinglish, or Hindi like ChatGPT. Generate{' '}
                      <strong>visual pictures &amp; infographics</strong>,{' '}
                      <strong>tables</strong>, <strong>interactive mindmaps</strong>,{' '}
                      <strong>PNG charts</strong>, <strong>production code</strong>, or upload any
                      PDF for verified{' '}
                      <span className="font-mono text-[#0284C7] dark:text-[#38BDF8]">L-line</span>{' '}
                      answers.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      {
                        label: 'Generate Visual Picture / Diagram (PNG)',
                        prompt:
                          activeDocument.lineCount > 0
                            ? `Create a clean visual architecture & workflow picture illustrating "${activeDocument.title}" with key components and flows.`
                            : 'Create a clean visual architecture picture showing Client App -> API Gateway -> Auth Service -> PostgreSQL & AI Engine.',
                        mindmap: false,
                        mode: 'image' as AgentResponseMode,
                      },
                      {
                        label: 'Comparison Table (Structured Matrix)',
                        prompt:
                          activeDocument.lineCount > 0
                            ? 'Create a complete comparison table of all requirements, conflicts, priority, and L-line references.'
                            : 'Create a detailed comparison table of PostgreSQL vs MongoDB vs Redis with ideal use cases and trade-offs.',
                        mindmap: false,
                        mode: 'table' as AgentResponseMode,
                      },
                      {
                        label: 'Visual Mindmap (Downloadable PNG/SVG)',
                        prompt:
                          activeDocument.lineCount > 0
                            ? 'Generate a structured visual mindmap of the requirements, conflicts, gaps, and stakeholders.'
                            : 'Generate a visual mindmap of building a secure full-stack SaaS product from discovery to deployment.',
                        mindmap: true,
                        mode: 'mindmap' as AgentResponseMode,
                      },
                      {
                        label: 'Visual Breakdown Chart (PNG/SVG)',
                        prompt:
                          activeDocument.lineCount > 0
                            ? 'Create a visual breakdown chart of requirement categories, conflicts, and gaps with counts and L-references.'
                            : 'Create a visual breakdown chart of engineering effort hours across Frontend, Backend API, Database, Security, and Testing.',
                        mindmap: false,
                        mode: 'chart' as AgentResponseMode,
                      },
                    ].map((starter) => (
                      <button
                        key={starter.label}
                        type="button"
                        onClick={() => void handleAsk(starter.prompt, starter.mindmap, starter.mode)}
                        className="rounded-xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] p-3 text-left text-xs hover:border-[#4F46E5]/45 dark:hover:border-[#38BDF8]/50 transition-colors cursor-pointer"
                      >
                        <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {starter.label}
                        </p>
                        <p className="mt-1 text-[11px] text-[#475569] dark:text-[#94A3B8] line-clamp-2">
                          {starter.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'user' ? (
                      <div className="max-w-[88%] rounded-2xl bg-gradient-to-r from-[#4F46E5] to-[#0284C7] dark:from-[#6366F1] dark:to-[#0EA5E9] text-white px-4 py-2.5 text-sm shadow-sm">
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                      </div>
                    ) : (
                      <article className="w-full max-w-full sm:max-w-[96%] surface-clay rounded-2xl p-3.5 sm:p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 text-xs">
                          <span className="font-semibold text-[#0284C7] dark:text-[#38BDF8]">
                            ReqLens Agent
                            {msg.model ? ` · ${msg.model}` : ''}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg.id, msg.text)}
                              className="inline-flex min-h-[32px] sm:min-h-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium hover:bg-[#EEF3F9] dark:hover:bg-[#1B2640] cursor-pointer"
                            >
                              {copiedMsgId === msg.id ? (
                                <>
                                  <Check className="h-3 w-3 text-[#059669] dark:text-[#34D399]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                            {ttsSupported && (
                              <button
                                type="button"
                                onClick={() => speakMessage(msg.id, msg.text)}
                                className="inline-flex min-h-[32px] sm:min-h-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium hover:bg-[#EEF3F9] dark:hover:bg-[#1B2640] cursor-pointer"
                              >
                                {speakingId === msg.id ? (
                                  <>
                                    <VolumeX className="h-3 w-3 text-[#E11D48] dark:text-[#FDA4AF]" />
                                    <span>Stop</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="h-3 w-3" />
                                    <span>Listen</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        <AgentMarkdownRenderer
                          content={msg.text}
                          onJumpToLine={(lineNum) => handleJumpToLines([lineNum])}
                        />

                        {/* Proof Citations */}
                        {msg.citations.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            <p className="text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8]">
                              Source Proof Citations ({msg.citations.length})
                            </p>
                            <div className="grid grid-cols-1 gap-1.5">
                              {msg.citations.map((cit, idx) => (
                                <button
                                  key={`${cit.line}-${idx}`}
                                  type="button"
                                  onClick={() => handleJumpToLines([cit.line])}
                                  className="flex items-start gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0C1220] px-3 py-2 text-left text-xs hover:border-[#0284C7]/50 dark:hover:border-[#38BDF8]/50 transition-colors cursor-pointer"
                                >
                                  <span className="font-mono font-semibold text-[#0284C7] dark:text-[#38BDF8] shrink-0 tabular-nums">
                                    L{cit.line}
                                  </span>
                                  <span className="flex-1 text-[#475569] dark:text-[#CBD5E1] break-words">
                                    &ldquo;{cit.quote}&rdquo;
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${
                                      cit.verified
                                        ? 'text-[#059669] dark:text-[#34D399]'
                                        : 'text-[#B45309] dark:text-[#FBBF24]'
                                    }`}
                                  >
                                    {cit.verified ? (
                                      <>
                                        <CheckCircle2 className="h-3 w-3" />
                                        <span>Verified</span>
                                      </>
                                    ) : (
                                      <>
                                        <AlertTriangle className="h-3 w-3" />
                                        <span>Check Line</span>
                                      </>
                                    )}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Explicit Gaps & Open Questions */}
                        {(msg.gapsFlagged.length > 0 || msg.openQuestionsFlagged.length > 0) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            {msg.gapsFlagged.length > 0 && (
                              <div className="rounded-xl border border-[#B45309]/25 dark:border-[#FBBF24]/25 bg-[#FEF3C7]/75 dark:bg-[#362B16]/75 p-3 space-y-1 text-xs">
                                <p className="font-semibold text-[#B45309] dark:text-[#FBBF24]">
                                  Gaps Flagged
                                </p>
                                <ul className="space-y-1 text-[#475569] dark:text-[#FDE68A]">
                                  {msg.gapsFlagged.map((g, idx) => (
                                    <li key={idx}>
                                      <span className="font-mono font-semibold">{g.code}:</span>{' '}
                                      {g.detail}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {msg.openQuestionsFlagged.length > 0 && (
                              <div className="rounded-xl border border-[#4F46E5]/25 dark:border-[#6366F1]/30 bg-[#EEF2FF] dark:bg-[#1A2544]/85 p-3 space-y-1 text-xs">
                                <p className="font-semibold text-[#4F46E5] dark:text-[#A5B4FC]">
                                  Open Questions
                                </p>
                                <ul className="space-y-1 text-[#475569] dark:text-[#CBD5E1]">
                                  {msg.openQuestionsFlagged.map((oq, idx) => (
                                    <li key={idx}>
                                      <span className="font-mono font-semibold">{oq.code}:</span>{' '}
                                      {oq.detail}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Interactive Visual Picture / Scene (PNG/SVG) */}
                        {msg.visualScene && (
                          <AgentVisualImageView
                            scene={msg.visualScene}
                            onJumpToLines={handleJumpToLines}
                          />
                        )}

                        {/* Interactive Mindmap */}
                        {msg.mindmap && (
                          <AgentMindmapView
                            mindmap={msg.mindmap}
                            onJumpToLines={handleJumpToLines}
                          />
                        )}

                        {/* Interactive Visual Chart (PNG/SVG) */}
                        {msg.visualChart && (
                          <AgentChartView
                            chart={msg.visualChart}
                            onJumpToLines={handleJumpToLines}
                          />
                        )}
                      </article>
                    )}
                  </div>
                ))
              )}

              {asking && (
                <div className="flex items-center gap-2.5 text-xs text-[#475569] dark:text-[#94A3B8]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
                  <span>Generating grounded response...</span>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Composer */}
            <div className="border-t border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#0E1422] p-3 sm:p-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2.5 shrink-0">
              {/* Output Format Mode Chips */}
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap min-w-0">
                  <span className="font-medium text-[#475569] dark:text-[#94A3B8] mr-1 shrink-0 whitespace-nowrap">
                    Format:
                  </span>
                  {(
                    [
                      { id: 'auto', label: 'Auto (ChatGPT)', Icon: ShieldCheck },
                      { id: 'image', label: 'Image / Picture', Icon: ImageIcon },
                      { id: 'table', label: 'Table', Icon: Table2 },
                      { id: 'mindmap', label: 'Mindmap', Icon: Network },
                      { id: 'chart', label: 'Chart', Icon: BarChart3 },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = responseMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setResponseMode(id)}
                        className={`inline-flex min-h-[34px] sm:min-h-0 shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-[#4F46E5]/45 dark:border-[#6366F1]/50 bg-[#EEF2FF] dark:bg-[#1A2544] text-[#4F46E5] dark:text-[#A5B4FC]'
                            : 'border-[var(--border-hairline)] text-[#475569] dark:text-[#94A3B8] hover:bg-[#EEF3F9] dark:hover:bg-[#172138]'
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
                {interimText && (
                  <span className="italic text-[#0284C7] dark:text-[#38BDF8] shrink-0">
                    Listening: &ldquo;{interimText}&rdquo;
                  </span>
                )}
              </div>

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={isListening ? stopListening : startListening}
                  title={
                    sttSupported
                      ? isListening
                        ? 'Stop voice input'
                        : 'Speak question (Web Speech)'
                      : 'Browser voice input unsupported'
                  }
                  aria-label={isListening ? 'Stop voice input' : 'Speak question'}
                  className={`flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition-colors shrink-0 cursor-pointer ${
                    isListening
                      ? 'border-[#E11D48] bg-[#FFE4E6] dark:bg-[#3B1D2A] text-[#BE123C] dark:text-[#FDA4AF]'
                      : 'border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>

                <textarea
                  rows={2}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleAsk(undefined, false);
                    }
                  }}
                  placeholder={`Ask about "${activeDocument.title}" or any question...`}
                  className="flex-1 min-w-0 resize-none rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />

                <button
                  type="button"
                  disabled={asking}
                  aria-label="Generate mindmap"
                  onClick={() =>
                    void handleAsk(
                      question.trim() ||
                        `Create a grounded visual mindmap of "${activeDocument.title}" with source line references.`,
                      true,
                      'mindmap',
                    )
                  }
                  className="btn-3d-secondary inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Network className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                  <span className="hidden sm:inline">Mindmap</span>
                </button>

                <button
                  type="button"
                  disabled={asking || question.trim().length < 2}
                  onClick={() => void handleAsk(undefined, false)}
                  className="btn-3d-primary inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-xl px-3.5 sm:px-4 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Send className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  <span>Ask</span>
                </button>
              </div>
            </div>
          </section>

          {/* RIGHT PANE: Saved Chats, Uploaded PDFs/Summaries, Custom Knowledge */}
          <aside
            className={`${
              mobilePane === 'library' ? 'flex' : 'hidden'
            } lg:flex flex-1 min-h-0 lg:col-span-4 flex-col bg-[#FFFFFF] dark:bg-[#0E1422] overflow-hidden`}
          >
            <div className="border-b border-[var(--border-hairline)] p-3 space-y-2.5 shrink-0">
              <button
                type="button"
                onClick={handleNewChat}
                className="btn-3d-primary inline-flex min-h-[42px] sm:min-h-0 w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span>Start New Chat</span>
              </button>

              <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#090D16] p-1 text-xs">
                {(
                  [
                    { id: 'chats', label: `Chats (${savedChats.length})`, Icon: History },
                    { id: 'sources', label: `Sources (${allDocuments.length})`, Icon: FileText },
                    { id: 'knowledge', label: `Train (${knowledgeItems.length})`, Icon: BookOpen },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = rightTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRightTab(id)}
                      className={`inline-flex min-h-[36px] sm:min-h-0 items-center justify-center gap-1 rounded-lg px-2 py-1.5 font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                        active
                          ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                          : 'text-[#475569] dark:text-[#94A3B8]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5">
              {rightTab === 'chats' && (
                <>
                  {savedChats.length === 0 ? (
                    <div className="rounded-xl border border-[var(--border-hairline)] p-5 text-center text-xs text-[#475569] dark:text-[#94A3B8]">
                      Saved conversations appear here automatically so you can resume any verified
                      thread across sessions.
                    </div>
                  ) : (
                    savedChats.map((chat) => {
                      const active = chat.id === activeChatId;
                      return (
                        <div
                          key={chat.id}
                          className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition-colors ${
                            active
                              ? 'border-[#0284C7]/45 dark:border-[#38BDF8]/50 bg-[#E0F2FE]/60 dark:bg-[#122B42]/75'
                              : 'border-[var(--border-hairline)] hover:bg-[#EEF3F9]/80 dark:hover:bg-[#172138]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveChatId(chat.id);
                              if (allDocuments.some((d) => d.id === chat.documentId)) {
                                setActiveDocId(chat.documentId);
                              }
                              setMobilePane('chat');
                            }}
                            className="flex-1 text-left min-w-0 cursor-pointer"
                          >
                            <p className="text-xs font-semibold truncate">{chat.title}</p>
                            <p className="mt-1 text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
                              {chat.messages.length} msgs · {formatShortTime(chat.updatedAt)}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteChat(chat.id)}
                            aria-label="Delete saved chat"
                            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-[#475569] dark:text-[#94A3B8] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {rightTab === 'sources' && (
                <>
                  {allDocuments.map((doc) => {
                    const active = doc.id === activeDocument.id;
                    const isBuiltIn =
                      doc.id === generalWorkspaceDoc.id ||
                      (transcriptDoc !== null && doc.id === transcriptDoc.id);
                    return (
                      <div
                        key={doc.id}
                        className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition-colors ${
                          active
                            ? 'border-[#4F46E5]/45 dark:border-[#6366F1]/50 bg-[#EEF2FF] dark:bg-[#1A2544]'
                            : 'border-[var(--border-hairline)] hover:bg-[#EEF3F9]/80 dark:hover:bg-[#172138]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveDocId(doc.id);
                            setMobilePane('chat');
                          }}
                          className="flex-1 text-left min-w-0 cursor-pointer"
                        >
                          <p className="text-xs font-semibold truncate">{doc.title}</p>
                          <p className="mt-1 text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
                            {doc.kind.toUpperCase()} · {doc.lineCount} lines
                            {active ? ' · Active' : ''}
                          </p>
                        </button>
                        {!isBuiltIn && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteDocument(doc.id)}
                            aria-label="Remove uploaded document"
                            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-[#475569] dark:text-[#94A3B8] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </>
              )}

              {rightTab === 'knowledge' && (
                <div className="space-y-3">
                  {/* Persistent Agent Training Instructions */}
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[#F4F7FB] dark:bg-[#090D16] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold">Custom Agent Training Instructions</p>
                      {trainingSavedNotice && (
                        <span className="text-[11px] font-semibold text-[#059669] dark:text-[#34D399]">
                          Saved
                        </span>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      value={customInstructions}
                      onChange={(e) => setCustomInstructions(e.target.value)}
                      placeholder="Train the agent permanently (e.g., Always explain in simple Hinglish, include a summary table, or enforce strict OWASP API security rules...)"
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveTrainingProfile()}
                        className="btn-3d-primary flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        Save Training Rules
                      </button>
                      <input
                        ref={trainingFileInputRef}
                        type="file"
                        accept=".pdf,.json,.txt,.md"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadTrainingFile(file);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => trainingFileInputRef.current?.click()}
                        className="btn-3d-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="h-3 w-3" />
                        <span>Train File</span>
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[#F4F7FB] dark:bg-[#090D16] p-3 space-y-2">
                    <p className="text-xs font-semibold">Add Domain Knowledge Snippet</p>
                    <input
                      type="text"
                      value={kbTitle}
                      onChange={(e) => setKbTitle(e.target.value)}
                      placeholder="Title (e.g., Payment Compliance Policy)"
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                    />
                    <input
                      type="text"
                      value={kbCategory}
                      onChange={(e) => setKbCategory(e.target.value)}
                      placeholder="Category (e.g., Glossary, Policy)"
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                    />
                    <textarea
                      rows={3}
                      value={kbContent}
                      onChange={(e) => setKbContent(e.target.value)}
                      placeholder="Rules, domain definitions, or glossary facts the AI Agent must follow..."
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddKnowledge()}
                      className="btn-3d-primary inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Save Knowledge Item</span>
                    </button>
                  </div>

                  {knowledgeItems.length === 0 ? (
                    <p className="text-center text-xs text-[#475569] dark:text-[#94A3B8] py-3">
                      No custom knowledge items yet. Add rules above to train your workspace agent.
                    </p>
                  ) : (
                    knowledgeItems.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[var(--border-hairline)] p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{item.title}</p>
                            <p className="text-[11px] text-[#0284C7] dark:text-[#38BDF8]">
                              {item.category}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleKnowledge(item)}
                              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                                item.enabled
                                  ? 'bg-[#D1FAE5] dark:bg-[#11302A] text-[#059669] dark:text-[#34D399]'
                                  : 'bg-[#EEF3F9] dark:bg-[#172138] text-[#475569] dark:text-[#94A3B8]'
                              }`}
                            >
                              {item.enabled ? 'Active' : 'Muted'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteKnowledge(item.id)}
                              aria-label="Delete knowledge item"
                              className="p-1 text-[#475569] dark:text-[#94A3B8] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-[#475569] dark:text-[#94A3B8] line-clamp-3 whitespace-pre-wrap">
                          {item.content}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
