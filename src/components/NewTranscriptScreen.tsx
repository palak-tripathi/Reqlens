import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FileAudio,
  FileText,
  Loader2,
  Mic,
  Plus,
  Square,
  Upload,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useMountedRef } from '../hooks/useMountedRef';
import { apiClient, ApiClientError, getCachedProjects } from '../lib/apiClient';
import type { ProjectSummary } from '../types/reqlens';
import { sanitizePlainText, sanitizeTranscriptText } from '../utils/sanitize';
import { normalizeTranscriptLines } from '../utils/transcript';
import type { AppRoute } from './Navbar';

interface NewTranscriptScreenProps {
  initialProjectId?: string;
  onNavigate: (next: AppRoute) => void;
}

const MAX_FILE_BYTES = 512 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 60000;
const MAX_TRANSCRIPT_LINES = 1200;

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
]);

function inferAudioMimeType(file: File): string | null {
  const rawType = file.type.split(';')[0].trim().toLowerCase();
  if (rawType && ALLOWED_AUDIO_MIME_TYPES.has(rawType)) {
    return rawType;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/m4a';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.mp4')) return 'audio/mp4';
  return null;
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error('Unable to read audio data.'));
    reader.readAsDataURL(blob);
  });
}

export function NewTranscriptScreen({
  initialProjectId,
  onNavigate,
}: NewTranscriptScreenProps) {
  const mountedRef = useMountedRef();

  const cachedProjects = getCachedProjects()?.projects ?? null;
  const [projects, setProjects] = useState<ProjectSummary[]>(() => cachedProjects ?? []);
  const [loadingProjects, setLoadingProjects] = useState(() => !cachedProjects);
  const [selectedProjectId, setSelectedProjectId] = useState(
    () =>
      initialProjectId ||
      (cachedProjects && cachedProjects.length > 0 ? cachedProjects[0].id : ''),
  );
  const [title, setTitle] = useState('');
  const [inputMode, setInputMode] = useState<'paste' | 'upload' | 'audio'>('paste');
  const [transcriptText, setTranscriptText] = useState('');
  const [uploadedFilename, setUploadedFilename] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showLinePreview, setShowLinePreview] = useState(false);

  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribingAudio, setTranscribingAudio] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const [quickProjectName, setQuickProjectName] = useState('');
  const [creatingQuickProject, setCreatingQuickProject] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const cached = getCachedProjects();
    if (cached) {
      setProjects(cached.projects);
      if (initialProjectId && cached.projects.some((p) => p.id === initialProjectId)) {
        setSelectedProjectId(initialProjectId);
      } else if (cached.projects.length > 0 && !selectedProjectId) {
        setSelectedProjectId(cached.projects[0].id);
      }
      setLoadingProjects(false);
      return;
    }

    let active = true;
    setLoadingProjects(true);
    apiClient
      .listProjects()
      .then((res) => {
        if (!active || !mountedRef.current) return;
        setProjects(res.projects);
        if (initialProjectId && res.projects.some((p) => p.id === initialProjectId)) {
          setSelectedProjectId(initialProjectId);
        } else if (res.projects.length > 0 && !selectedProjectId) {
          setSelectedProjectId(res.projects[0].id);
        }
      })
      .catch((err) => {
        if (!active || !mountedRef.current) return;
        setError(err instanceof ApiClientError ? err.message : 'Unable to load projects.');
      })
      .finally(() => {
        if (active && mountedRef.current) setLoadingProjects(false);
      });

    return () => {
      active = false;
    };
  }, [initialProjectId, mountedRef]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    };
  }, []);

  const normalizedLines = useMemo(() => normalizeTranscriptLines(transcriptText), [transcriptText]);

  const wordCount = useMemo(() => {
    const trimmed = transcriptText.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [transcriptText]);

  const processSelectedFile = async (file: File) => {
    setError(null);
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.txt')) {
      setError('Only plain-text (.txt) files are supported.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.size === 0) {
      setError('The selected .txt file is empty.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('File exceeds the 512 KB upload limit.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    try {
      const content = await file.text();
      if (!mountedRef.current) return;
      if (content.includes('\u0000')) {
        setError('Uploaded file appears to be binary rather than plain UTF-8 text.');
        return;
      }
      setTranscriptText(sanitizeTranscriptText(content, MAX_TRANSCRIPT_CHARS));
      setUploadedFilename(sanitizePlainText(file.name, 140));
      if (!title.trim()) {
        setTitle(sanitizePlainText(file.name.replace(/\.txt$/i, ''), 140));
      }
    } catch {
      if (mountedRef.current) setError('Unable to read the selected file.');
    }
  };

  const transcribeBlob = async (blob: Blob, mimeType: string, labelName?: string) => {
    if (blob.size === 0) {
      setError('Recorded or selected audio is empty.');
      return;
    }
    if (blob.size > MAX_AUDIO_BYTES) {
      setError('Audio exceeds the 10 MB upload limit.');
      return;
    }

    setTranscribingAudio(true);
    setTranscribeStatus('Transcribing audio recording...');
    setError(null);

    try {
      const audioBase64 = await blobToBase64(blob);
      const result = await apiClient.transcribeAudio({ audioBase64, mimeType });
      if (!mountedRef.current) return;
      const sanitizedVoiceText = sanitizeTranscriptText(result.transcriptText, MAX_TRANSCRIPT_CHARS);
      setTranscriptText((prev) =>
        prev.trim() ? `${prev.trim()}\n${sanitizedVoiceText}` : sanitizedVoiceText,
      );
      if (!title.trim()) {
        const defaultName = labelName
          ? sanitizePlainText(labelName.replace(/\.(webm|mp3|wav|ogg|m4a|mp4|aac)$/i, ''), 140)
          : `Voice Recording ${new Date().toLocaleDateString()}`;
        setTitle(defaultName);
      }
      setTranscribeStatus('Audio transcribed. Review or edit the indexed lines below.');
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to transcribe audio right now. Please try again.',
      );
      setTranscribeStatus(null);
    } finally {
      if (mountedRef.current) setTranscribingAudio(false);
    }
  };

  const handleStartRecording = async () => {
    setError(null);
    setTranscribeStatus(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Live microphone recording is not supported in this browser. Upload an audio file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const chosenMime = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type)) || 'audio/webm';
      const recorder = new MediaRecorder(stream, MediaRecorder.isTypeSupported(chosenMime) ? { mimeType: chosenMime } : undefined);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = (recorder.mimeType || chosenMime).split(';')[0].trim().toLowerCase();
        const blob = new Blob(audioChunksRef.current, { type: finalMime || 'audio/webm' });
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        if (mountedRef.current) {
          setRecording(false);
          void transcribeBlob(blob, finalMime || 'audio/webm');
        }
      };

      mediaRecorderRef.current = recorder;
      setRecordingSeconds(0);
      setRecording(true);
      recorder.start(250);
    } catch (err) {
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      if (!mountedRef.current) return;
      setRecording(false);
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        setError('Microphone permission was denied. Allow microphone access or upload an audio file.');
      } else {
        setError('Unable to access your microphone. Please check device permissions or upload an audio file.');
      }
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const mimeType = inferAudioMimeType(file);
    if (!mimeType) {
      setError('Unsupported audio format. Please upload .webm, .mp3, .wav, .ogg, .m4a, or .aac.');
      if (audioInputRef.current) audioInputRef.current.value = '';
      return;
    }
    await transcribeBlob(file, mimeType, file.name);
    if (audioInputRef.current) audioInputRef.current.value = '';
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await processSelectedFile(file);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await processSelectedFile(file);
  };

  const handleQuickCreateProject = async () => {
    const cleanedName = sanitizePlainText(quickProjectName, 120);
    if (cleanedName.length < 2) {
      setError('Project name must be at least 2 characters.');
      return;
    }
    setCreatingQuickProject(true);
    setError(null);
    try {
      const res = await apiClient.createProject({
        name: cleanedName,
        description: '',
      });
      if (!mountedRef.current) return;
      setProjects((prev) => [res.project, ...prev]);
      setSelectedProjectId(res.project.id);
      setQuickProjectName('');
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to create project.');
      }
    } finally {
      if (mountedRef.current) setCreatingQuickProject(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const cleanedTitle = sanitizePlainText(title, 160);
    if (!selectedProjectId) {
      setError('Please select or create a project first.');
      return;
    }
    if (cleanedTitle.length < 2) {
      setError('Transcript title must be at least 2 characters long.');
      return;
    }

    const cleaned = sanitizeTranscriptText(transcriptText, MAX_TRANSCRIPT_CHARS);
    if (cleaned.length < 20) {
      setError('Transcript text must be at least 20 characters long.');
      return;
    }
    if (cleaned.length > MAX_TRANSCRIPT_CHARS) {
      setError(`Transcript exceeds the ${MAX_TRANSCRIPT_CHARS.toLocaleString()} character limit.`);
      return;
    }
    if (normalizedLines.length > MAX_TRANSCRIPT_LINES) {
      setError(`Transcript exceeds the ${MAX_TRANSCRIPT_LINES} line limit.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.createTranscript({
        projectId: selectedProjectId,
        title: cleanedTitle,
        originalText: cleaned,
      });
      if (!mountedRef.current) return;
      onNavigate({ view: 'processing', transcriptId: res.transcript.id });
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to submit transcript.');
        setSubmitting(false);
      }
    }
  };

  return (
    <div className="mx-auto max-w-[960px] px-4 sm:px-6 py-5 sm:py-8">
      <button
        type="button"
        onClick={() =>
          onNavigate(
            selectedProjectId
              ? { view: 'project-workspace', projectId: selectedProjectId }
              : { view: 'dashboard' },
          )
        }
        className="inline-flex items-center gap-1.5 min-h-[40px] text-sm font-medium text-[#475569] dark:text-[#94A3B8] hover:text-[#4F46E5] dark:hover:text-[#38BDF8] transition-colors cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>{selectedProjectId ? 'Back to Project' : 'Back to Dashboard'}</span>
      </button>

      <div className="mt-3 sm:mt-4">
        <h1 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
          New Transcript
        </h1>
        <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
          Paste meeting notes, upload a plain-text (.txt) file, or record/upload audio for
          transcription and requirements extraction.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/40 bg-[#FFE4E6]/80 dark:bg-[#3B1D2A]/85 p-4 text-sm text-[#BE123C] dark:text-[#FDA4AF]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="surface-clay mt-5 sm:mt-8 rounded-2xl sm:rounded-3xl p-4 sm:p-8 space-y-5 sm:space-y-6"
      >
        {/* Project + Title */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label htmlFor="transcript-project" className="block text-sm font-semibold mb-2">
              Target Project
            </label>
            {loadingProjects ? (
              <div className="flex items-center gap-2 text-sm text-[#475569] dark:text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
                <span>Loading projects...</span>
              </div>
            ) : projects.length === 0 ? (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={quickProjectName}
                  onChange={(e) => setQuickProjectName(e.target.value)}
                  placeholder="New project name..."
                  className="flex-1 rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
                <button
                  type="button"
                  disabled={creatingQuickProject}
                  onClick={() => void handleQuickCreateProject()}
                  className="btn-3d-primary inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create</span>
                </button>
              </div>
            ) : (
              <select
                id="transcript-project"
                required
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label htmlFor="transcript-title" className="block text-sm font-semibold mb-2">
              Transcript Title
            </label>
            <input
              id="transcript-title"
              type="text"
              required
              minLength={2}
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Stakeholder Kickoff — Billing Workflow"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
            />
          </div>
        </div>

        {/* Input Mode Tabs */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
            <div className="grid grid-cols-3 sm:inline-flex rounded-xl bg-[#EEF3F9] dark:bg-[#0C1220] p-1 border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`rounded-lg px-2 sm:px-4 min-h-[38px] py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  inputMode === 'paste'
                    ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                    : 'text-[#475569] dark:text-[#94A3B8]'
                }`}
              >
                Paste Text
              </button>
              <button
                type="button"
                onClick={() => setInputMode('upload')}
                className={`rounded-lg px-2 sm:px-4 min-h-[38px] py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  inputMode === 'upload'
                    ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                    : 'text-[#475569] dark:text-[#94A3B8]'
                }`}
              >
                Upload .txt
              </button>
              <button
                type="button"
                onClick={() => setInputMode('audio')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 sm:px-4 min-h-[38px] py-1.5 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  inputMode === 'audio'
                    ? 'bg-[#FFFFFF] dark:bg-[#1B2640] text-[#4F46E5] dark:text-[#38BDF8] shadow-sm'
                    : 'text-[#475569] dark:text-[#94A3B8]'
                }`}
              >
                <Mic className="h-3.5 w-3.5 shrink-0" />
                <span>Audio</span>
              </button>
            </div>

            {normalizedLines.length > 0 && (
              <button
                type="button"
                onClick={() => setShowLinePreview((p) => !p)}
                className="btn-3d-secondary inline-flex items-center justify-center gap-1.5 rounded-xl px-3 min-h-[38px] py-1.5 text-xs font-semibold cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                <span>{showLinePreview ? 'Edit Content' : 'Preview Numbered Lines'}</span>
              </button>
            )}
          </div>

          {inputMode === 'upload' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              className={`mb-4 rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                dragging
                  ? 'border-[#0284C7] dark:border-[#38BDF8] bg-[#E0F2FE]/60 dark:bg-[#122B42]/70'
                  : 'border-[var(--border-hairline)] bg-[#EEF3F9]/75 dark:bg-[#0C1220]/85'
              }`}
            >
              <Upload className="mx-auto h-7 w-7 text-[#0284C7] dark:text-[#38BDF8]" />
              <p className="mt-3 text-sm font-semibold">
                Drag and drop a .txt transcript file here
              </p>
              <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8]">
                Plain UTF-8 .txt files up to 512 KB
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,text/plain"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
                id="transcript-file-drop"
              />
              <label
                htmlFor="transcript-file-drop"
                className="btn-3d-secondary mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Choose .txt File
              </label>
              {uploadedFilename && (
                <p className="mt-3 text-xs font-medium text-[#059669] dark:text-[#34D399]">
                  Loaded: {uploadedFilename}
                </p>
              )}
            </div>
          )}

          {inputMode === 'audio' && (
            <div className="mb-4 rounded-2xl border border-[var(--border-hairline)] bg-[#EEF3F9]/75 dark:bg-[#0C1220]/85 p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold">
                    Live Microphone Capture or Audio Upload
                  </p>
                  <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8]">
                    Record directly from your microphone or upload .webm, .mp3, .wav, .ogg, or .m4a
                    (max 10 MB) for automatic speech-to-transcript conversion.
                  </p>
                </div>

                {recording && (
                  <div className="inline-flex items-center gap-2 rounded-lg bg-[#FFE4E6] dark:bg-[#3B1D2A] px-3 py-1.5 font-mono text-xs font-semibold text-[#BE123C] dark:text-[#FDA4AF] tabular-nums shrink-0">
                    <span className="h-2 w-2 rounded-full bg-[#BE123C] dark:bg-[#FDA4AF] animate-pulse" />
                    <span>REC {formatDuration(recordingSeconds)}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3">
                {!recording ? (
                  <button
                    type="button"
                    disabled={transcribingAudio}
                    onClick={() => void handleStartRecording()}
                    className="btn-3d-primary inline-flex items-center justify-center gap-2 rounded-xl px-4 min-h-[44px] py-2.5 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>Start Recording</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopRecording}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#E11D48] px-4 min-h-[44px] py-2.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Stop &amp; Transcribe</span>
                  </button>
                )}

                <input
                  ref={audioInputRef}
                  type="file"
                  accept=".webm,.mp3,.wav,.ogg,.m4a,.aac,audio/*"
                  onChange={(e) => void handleAudioFileChange(e)}
                  className="hidden"
                  id="transcript-audio-upload"
                />
                <label
                  htmlFor="transcript-audio-upload"
                  className={`btn-3d-secondary inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl px-4 min-h-[44px] py-2.5 text-xs font-semibold ${
                    recording || transcribingAudio ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  <FileAudio className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                  <span>Upload Audio File</span>
                </label>

                {transcribingAudio && (
                  <div className="inline-flex items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
                    <span>Transcribing audio...</span>
                  </div>
                )}
              </div>

              {transcribeStatus && !transcribingAudio && (
                <p className="text-xs font-medium text-[#059669] dark:text-[#34D399]">
                  {transcribeStatus}
                </p>
              )}
            </div>
          )}

          {showLinePreview && normalizedLines.length > 0 ? (
            <div className="max-h-[340px] overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3 sm:p-4 font-mono text-xs leading-relaxed">
              {normalizedLines.map((line) => (
                <div key={line.lineNumber} className="flex gap-3 sm:gap-4 py-0.5">
                  <span className="w-9 sm:w-10 shrink-0 select-none text-right text-[#0284C7] dark:text-[#38BDF8] tabular-nums">
                    L{line.lineNumber}
                  </span>
                  <span className="whitespace-pre-wrap break-words min-w-0 flex-1">{line.text || ' '}</span>
                </div>
              ))}
            </div>
          ) : (
            (inputMode === 'paste' || transcriptText.length > 0) && (
              <textarea
                id="transcript-text"
                rows={9}
                required
                value={transcriptText}
                onChange={(e) => setTranscriptText(e.target.value)}
                placeholder="Paste your meeting transcript here (each line receives a stable L1, L2, ... reference)..."
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-3.5 sm:p-4 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
              />
            )
          )}

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
            <span>
              {wordCount.toLocaleString()} words · {normalizedLines.length} lines
            </span>
            <span>
              {transcriptText.length.toLocaleString()} / {MAX_TRANSCRIPT_CHARS.toLocaleString()}{' '}
              characters
            </span>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 border-t border-[var(--border-hairline)] pt-5 sm:pt-6">
          <button
            type="button"
            onClick={() => onNavigate({ view: 'dashboard' })}
            className="btn-3d-secondary w-full sm:w-auto justify-center inline-flex items-center rounded-xl px-5 min-h-[44px] py-2.5 text-sm font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !selectedProjectId}
            className="btn-3d-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl px-6 min-h-[46px] py-2.5 text-sm font-semibold disabled:opacity-50 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            <span>{submitting ? 'Submitting...' : 'Analyze Transcript'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
