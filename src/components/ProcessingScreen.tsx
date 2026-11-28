import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMountedRef } from '../hooks/useMountedRef';
import {
  apiClient,
  ApiClientError,
  consumeJustCreatedTranscript,
} from '../lib/apiClient';
import type { TranscriptRecord } from '../types/reqlens';
import type { AppRoute } from './Navbar';

interface ProcessingScreenProps {
  transcriptId: string;
  onNavigate: (next: AppRoute) => void;
}

const ACTIVE_STATUS_MESSAGES = [
  'Reading your transcript',
  'Detecting conflicts and requirement gaps',
  'Organizing user stories and open questions',
  'Validating source line references',
];

export function ProcessingScreen({ transcriptId, onNavigate }: ProcessingScreenProps) {
  const [transcript, setTranscript] = useState<TranscriptRecord | null>(null);
  const [status, setStatus] = useState<'loading' | 'extracting' | 'completed' | 'failed'>(
    'loading',
  );
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [msgIndex, setMsgIndex] = useState(0);
  const startedRef = useRef(false);
  const runningRef = useRef(false);
  const mountedRef = useMountedRef();

  useEffect(() => {
    if (status !== 'extracting') return;
    const start = Date.now();
    const timer = window.setInterval(() => {
      if (mountedRef.current) {
        setElapsedSeconds(Math.floor((Date.now() - start) / 1000));
      }
    }, 500);
    const msgTimer = window.setInterval(() => {
      if (mountedRef.current) {
        setMsgIndex((idx) => (idx + 1) % ACTIVE_STATUS_MESSAGES.length);
      }
    }, 2800);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(msgTimer);
    };
  }, [status, mountedRef]);

  const executeExtraction = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setStatus('extracting');
    setError(null);
    setElapsedSeconds(0);
    setMsgIndex(0);

    try {
      const res = await apiClient.extractTranscript(transcriptId);
      if (!mountedRef.current) return;
      setTranscript(res.transcript);
      setStatus('completed');
      onNavigate({ view: 'review', transcriptId });
    } catch (err) {
      if (!mountedRef.current) return;
      setStatus('failed');
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'AI extraction encountered an error. Please retry.',
      );
    } finally {
      runningRef.current = false;
    }
  }, [transcriptId, onNavigate, mountedRef]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const justCreated = consumeJustCreatedTranscript(transcriptId);
    if (justCreated) {
      setTranscript(justCreated);
      if (justCreated.processingStatus === 'completed') {
        setStatus('completed');
        onNavigate({ view: 'review', transcriptId });
      } else {
        void executeExtraction();
      }
      return;
    }

    apiClient
      .getTranscriptDetail(transcriptId)
      .then((detail) => {
        if (!mountedRef.current) return;
        setTranscript(detail.transcript);
        if (detail.transcript.processingStatus === 'completed') {
          setStatus('completed');
          onNavigate({ view: 'review', transcriptId });
        } else if (detail.transcript.processingStatus === 'processing') {
          setStatus('extracting');
        } else {
          void executeExtraction();
        }
      })
      .catch((err) => {
        if (!mountedRef.current) return;
        setStatus('failed');
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to retrieve transcript details.',
        );
      });
  }, [transcriptId, executeExtraction, onNavigate, mountedRef]);

  return (
    <div className="min-h-[calc(100vh-65px)] flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="surface-clay w-full max-w-lg rounded-2xl sm:rounded-3xl p-5 sm:p-8"
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#4F46E5] dark:text-[#38BDF8]">
              Requirements Analysis Pipeline
            </p>
            <h1 className="mt-1 font-display text-lg sm:text-xl font-bold truncate">
              {transcript?.title || 'Preparing transcript'}
            </h1>
          </div>
          {status === 'extracting' && (
            <span className="font-mono text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums shrink-0">
              {elapsedSeconds}s elapsed
            </span>
          )}
        </div>

        <div className="py-8">
          {(status === 'loading' || status === 'extracting') && (
            <div className="flex flex-col items-center text-center">
              <div className="surface-glass flex h-16 w-16 items-center justify-center rounded-2xl">
                <Loader2 className="h-7 w-7 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
              </div>
              <h2 className="mt-5 font-display text-lg font-semibold">
                {status === 'loading'
                  ? 'Checking transcript status'
                  : ACTIVE_STATUS_MESSAGES[msgIndex]}
              </h2>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Running requirement extraction, contradiction checks, gap analysis, and source-line
                verification. Results open automatically once saved.
              </p>
            </div>
          )}

          {status === 'completed' && (
            <div className="flex flex-col items-center text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D1FAE5] dark:bg-[#11302A]">
                <CheckCircle2 className="h-6 w-6 text-[#059669] dark:text-[#34D399]" />
              </div>
              <h2 className="mt-5 font-display text-lg font-semibold">Extraction complete</h2>
              <p className="mt-2 text-sm text-[#475569] dark:text-[#94A3B8]">
                Opening Review Workspace...
              </p>
              <button
                type="button"
                onClick={() => onNavigate({ view: 'review', transcriptId })}
                className="btn-3d-primary mt-5 w-full sm:w-auto min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
              >
                Open Review Workspace
              </button>
            </div>
          )}

          {status === 'failed' && (
            <div className="space-y-5">
              <div
                role="alert"
                className="flex items-start gap-3 rounded-2xl border border-[#F43F5E]/40 bg-[#FFE4E6]/85 dark:bg-[#3B1D2A]/85 p-4 text-sm"
              >
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-[#BE123C] dark:text-[#FDA4AF]" />
                <div>
                  <p className="font-semibold">Extraction failed</p>
                  <p className="mt-1 text-xs leading-relaxed">
                    {error || 'An unexpected error occurred during extraction.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'dashboard' })}
                  className="btn-3d-secondary w-full sm:w-auto justify-center inline-flex items-center gap-1.5 rounded-xl px-4 min-h-[44px] py-2.5 text-sm font-medium cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Dashboard</span>
                </button>

                <button
                  type="button"
                  onClick={() => void executeExtraction()}
                  className="btn-3d-primary w-full sm:w-auto justify-center inline-flex items-center gap-2 rounded-xl px-5 min-h-[44px] py-2.5 text-sm font-semibold cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Retry Extraction</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
