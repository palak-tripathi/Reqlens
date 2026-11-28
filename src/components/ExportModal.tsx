import { AlertCircle, CheckCircle2, Download, FileText, Loader2, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMountedRef } from '../hooks/useMountedRef';
import { apiClient, ApiClientError } from '../lib/apiClient';
import type {
  ExtractedItemRecord,
  ProjectSummary,
  TranscriptRecord,
  WebhookSummary,
} from '../types/reqlens';

interface ExportModalProps {
  project: ProjectSummary;
  transcript: TranscriptRecord;
  items: ExtractedItemRecord[];
  onClose: () => void;
}

export function ExportModal({ project, transcript, items, onClose }: ExportModalProps) {
  const mountedRef = useMountedRef();
  const revokeTimerRef = useRef<number | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [webhooks, setWebhooks] = useState<WebhookSummary[]>([]);
  const [loadingWebhooks, setLoadingWebhooks] = useState(true);
  const [selectedWebhookId, setSelectedWebhookId] = useState('');
  const [dispatching, setDispatching] = useState(false);
  const [dispatchMessage, setDispatchMessage] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .listWebhooks()
      .then((res) => {
        if (!mountedRef.current) return;
        setWebhooks(res.webhooks);
        if (res.webhooks.length > 0) {
          setSelectedWebhookId(res.webhooks[0].id);
        }
      })
      .catch(() => {
        // non-fatal if webhooks fail to load
      })
      .finally(() => {
        if (mountedRef.current) setLoadingWebhooks(false);
      });

    return () => {
      if (revokeTimerRef.current !== null) {
        window.clearTimeout(revokeTimerRef.current);
      }
    };
  }, [mountedRef]);

  const approvedCount = items.filter((i) => i.reviewStatus === 'approved').length;
  const pendingCount = items.filter((i) => i.reviewStatus === 'pending').length;
  const unverifiedCount = items.filter((i) => i.reviewStatus === 'unverified').length;
  const rejectedCount = items.filter((i) => i.reviewStatus === 'rejected').length;

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      const { blob, filename } = await apiClient.downloadDocx(transcript.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      revokeTimerRef.current = window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Failed to generate DOCX document. Please try again.',
        );
      }
    } finally {
      if (mountedRef.current) setDownloading(false);
    }
  };

  const handleDispatchWebhook = async () => {
    if (!selectedWebhookId) return;
    setDispatching(true);
    setDispatchMessage(null);
    setError(null);
    try {
      const res = await apiClient.dispatchWebhook(selectedWebhookId, transcript.id);
      if (!mountedRef.current) return;
      if (res.delivered) {
        setDispatchMessage(
          `Delivered ${res.itemCount} verified items cleanly (HTTP ${res.upstreamStatus}).`,
        );
      } else {
        setError(`Endpoint responded with HTTP ${res.upstreamStatus}.`);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to send requirements payload to custom API endpoint.',
        );
      }
    } finally {
      if (mountedRef.current) setDispatching(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="surface-clay w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[92dvh] overflow-y-auto shadow-2xl">
        <div
          className="mx-auto mb-3.5 h-1.5 w-10 rounded-full bg-[#CBD5E1] dark:bg-[#334155] sm:hidden"
          aria-hidden="true"
        />
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] dark:bg-[#122B42]">
              <FileText className="h-5 w-5 text-[#0284C7] dark:text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2 id="export-modal-title" className="font-display text-lg font-bold truncate">
                Export &amp; Downstream Delivery
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                {project.name} · {transcript.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="flex h-10 w-10 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg hover:bg-[#EBF0F7] dark:hover:bg-[#1B2640] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
            Generates a formatted Word document including Detected Conflicts, Functional,
            Non-Functional, and Compliance Requirements, Gap Analysis, User Stories with Acceptance
            Criteria, Open Questions, Stakeholders, source line numbers, and review statuses.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] p-4 tabular-nums">
            <div>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">Approved</p>
              <p className="mt-0.5 font-display text-lg font-bold text-[#0284C7] dark:text-[#38BDF8]">{approvedCount}</p>
            </div>
            <div>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">Pending</p>
              <p className="mt-0.5 font-display text-lg font-bold">{pendingCount}</p>
            </div>
            <div>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">Unverified</p>
              <p className="mt-0.5 font-display text-lg font-bold">{unverifiedCount}</p>
            </div>
            <div>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">Rejected</p>
              <p className="mt-0.5 font-display text-lg font-bold">{rejectedCount}</p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9]/80 dark:bg-[#0C1220]/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold">Send to Your API (Signed Webhook)</p>
              <span className="text-[11px] font-mono text-[#4F46E5] dark:text-[#38BDF8]">
                JSON + HMAC-SHA256
              </span>
            </div>

            {loadingWebhooks ? (
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                Checking configured endpoints...
              </p>
            ) : webhooks.length === 0 ? (
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                No custom webhook APIs configured yet. Add an HTTPS endpoint under Settings &amp;
                Profile to push structured specifications directly to your own API.
              </p>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <select
                  aria-label="Select custom webhook endpoint"
                  value={selectedWebhookId}
                  onChange={(e) => setSelectedWebhookId(e.target.value)}
                  className="surface-neu w-full min-w-0 flex-1 rounded-xl px-3 py-2.5 text-xs"
                >
                  {webhooks.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.targetUrl})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={dispatching || !selectedWebhookId}
                  onClick={() => void handleDispatchWebhook()}
                  className="btn-3d-secondary inline-flex w-full sm:w-auto min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {dispatching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{dispatching ? 'Sending...' : 'Push to API'}</span>
                </button>
              </div>
            )}
          </div>

          {dispatchMessage && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#10B981]/35 bg-[#D1FAE5]/80 dark:bg-[#11302A]/85 p-3.5 text-xs">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#059669] dark:text-[#34D399]" />
              <span>{dispatchMessage}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/40 bg-[#FFE4E6]/85 dark:bg-[#3B1D2A]/85 p-3.5 text-sm"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#BE123C] dark:text-[#FDA4AF]" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 border-t border-[var(--border-hairline)] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="btn-3d-secondary w-full sm:w-auto min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className="btn-3d-primary inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {downloading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{downloading ? 'Generating DOCX...' : 'Download .docx'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
