import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Download,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useMountedRef } from '../hooks/useMountedRef';
import {
  apiClient,
  ApiClientError,
  getCachedProjectTranscripts,
} from '../lib/apiClient';
import type { ProjectSummary, TranscriptRecord } from '../types/reqlens';
import { sanitizePlainText } from '../utils/sanitize';
import { formatShortDate } from '../utils/transcript';
import type { AppRoute } from './Navbar';

interface ProjectWorkspaceProps {
  projectId: string;
  onNavigate: (next: AppRoute) => void;
}

export function ProjectWorkspace({ projectId, onNavigate }: ProjectWorkspaceProps) {
  const mountedRef = useMountedRef();
  const revokeTimerRef = useRef<number | null>(null);

  const cachedInitial = getCachedProjectTranscripts(projectId);
  const [project, setProject] = useState<ProjectSummary | null>(
    () => cachedInitial?.project ?? null,
  );
  const [transcripts, setTranscripts] = useState<TranscriptRecord[]>(
    () => cachedInitial?.transcripts ?? [],
  );
  const [loading, setLoading] = useState(() => !cachedInitial);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [editingProject, setEditingProject] = useState(false);
  const [editName, setEditName] = useState(() => cachedInitial?.project.name ?? '');
  const [editDesc, setEditDesc] = useState(() => cachedInitial?.project.description ?? '');
  const [savingProject, setSavingProject] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);

  useEffect(() => {
    return () => {
      if (revokeTimerRef.current !== null) {
        window.clearTimeout(revokeTimerRef.current);
        revokeTimerRef.current = null;
      }
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    const cached = getCachedProjectTranscripts(projectId);
    if (cached) {
      setProject(cached.project);
      setTranscripts(cached.transcripts);
      setEditName(cached.project.name);
      setEditDesc(cached.project.description);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.listProjectTranscripts(projectId);
      if (!mountedRef.current) return;
      setProject(data.project);
      setTranscripts(data.transcripts);
      setEditName(data.project.name);
      setEditDesc(data.project.description);
    } catch (err) {
      if (mountedRef.current) {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load project workspace.',
        );
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [mountedRef, projectId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleSaveProject = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = sanitizePlainText(editName, 120);
    const cleanedDesc = sanitizePlainText(editDesc, 500);
    if (!project || cleanedName.length < 2) return;
    setSavingProject(true);
    setError(null);
    try {
      const res = await apiClient.updateProject(project.id, {
        name: cleanedName,
        description: cleanedDesc,
      });
      if (!mountedRef.current) return;
      setProject(res.project);
      setEditingProject(false);
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to update project.');
      }
    } finally {
      if (mountedRef.current) setSavingProject(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!project) return;
    setDeletingProject(true);
    try {
      await apiClient.deleteProject(project.id);
      if (!mountedRef.current) return;
      onNavigate({ view: 'dashboard' });
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to delete project.');
        setDeletingProject(false);
      }
    }
  };

  const handleExportTranscript = async (transcriptId: string) => {
    setDownloadingId(transcriptId);
    setError(null);
    try {
      const { blob, filename } = await apiClient.downloadDocx(transcriptId);
      if (!mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revokeTimerRef.current !== null) {
        window.clearTimeout(revokeTimerRef.current);
      }
      revokeTimerRef.current = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        revokeTimerRef.current = null;
      }, 1000);
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to export DOCX.');
      }
    } finally {
      if (mountedRef.current) setDownloadingId(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1200px] px-6 py-12 flex items-center gap-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
        <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
        <span>Loading project workspace...</span>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-[900px] px-6 py-12">
        <div className="surface-clay rounded-2xl p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[#BE123C] dark:text-[#FDA4AF]" />
          <h1 className="mt-4 font-display text-xl font-bold">Project not found</h1>
          <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
            {error || 'This project does not exist or belongs to another account.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'dashboard' })}
            className="btn-3d-primary mt-6 rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
          >
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-5 sm:py-8 space-y-6 sm:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate({ view: 'dashboard' })}
          className="inline-flex items-center gap-1.5 min-h-[40px] text-sm font-medium text-[#475569] dark:text-[#94A3B8] hover:text-[#4F46E5] dark:hover:text-[#38BDF8] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Dashboard</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditingProject(true)}
            className="btn-3d-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 min-h-[40px] py-2 text-xs font-semibold cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Edit Project</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] px-3.5 min-h-[40px] py-2 text-xs font-semibold text-[#BE123C] dark:text-[#FDA4AF] hover:bg-[#FFE4E6]/70 dark:hover:bg-[#3B1D2A] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/40 bg-[#FFE4E6]/80 dark:bg-[#3B1D2A]/85 p-4 text-sm text-[#BE123C] dark:text-[#FDA4AF]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Project Overview Card */}
      <section className="surface-clay rounded-2xl sm:rounded-3xl p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-[#475569] dark:text-[#94A3B8] tabular-nums">
            Project Workspace · Created {formatShortDate(project.createdAt)}
          </p>
          <h1 className="font-display text-xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            {project.name}
          </h1>
          <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
            {project.description || 'No project description provided.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate({ view: 'new-transcript', projectId: project.id })}
          className="btn-3d-primary w-full sm:w-auto justify-center inline-flex items-center gap-2 rounded-2xl px-5 min-h-[44px] py-3 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>Create New Transcript</span>
        </button>
      </section>

      {/* Project Summary Numbers */}
      <section className="grid grid-cols-3 gap-2.5 sm:gap-4 tabular-nums">
        <div className="surface-clay rounded-2xl p-3.5 sm:p-5">
          <p className="text-[11px] sm:text-xs text-[#475569] dark:text-[#94A3B8] truncate">Transcripts</p>
          <p className="mt-1 font-display text-xl sm:text-2xl font-extrabold text-[#4F46E5] dark:text-[#A5B4FC]">
            {project.transcriptCount}
          </p>
        </div>
        <div className="surface-clay rounded-2xl p-3.5 sm:p-5">
          <p className="text-[11px] sm:text-xs text-[#475569] dark:text-[#94A3B8] truncate">Extracted</p>
          <p className="mt-1 font-display text-xl sm:text-2xl font-extrabold text-[#0284C7] dark:text-[#38BDF8]">
            {project.completedCount}
          </p>
        </div>
        <div className="surface-clay rounded-2xl p-3.5 sm:p-5">
          <p className="text-[11px] sm:text-xs text-[#475569] dark:text-[#94A3B8] truncate">Pending</p>
          <p className="mt-1 font-display text-xl sm:text-2xl font-extrabold text-[#B45309] dark:text-[#FBBF24]">
            {project.pendingReviewCount}
          </p>
        </div>
      </section>

      {/* Transcripts & Extraction History */}
      <section className="surface-clay rounded-2xl sm:rounded-3xl p-5 sm:p-8">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <h2 className="font-display text-lg font-bold">Transcripts &amp; Extraction History</h2>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
              Open any completed transcript to inspect source traceability or export DOCX.
            </p>
          </div>
        </div>

        {transcripts.length === 0 ? (
          <div className="py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#D1FAE5] dark:bg-[#11302A] text-[#059669] dark:text-[#34D399]">
              <FileText className="h-5 w-5" />
            </div>
            <h3 className="mt-4 font-display text-lg font-semibold">No transcripts yet</h3>
            <p className="mx-auto mt-1.5 max-w-sm text-sm text-[#475569] dark:text-[#94A3B8]">
              Add your first meeting transcript to extract requirements, user stories, open
              questions, and stakeholders.
            </p>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'new-transcript', projectId: project.id })}
              className="btn-3d-primary mt-5 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add First Transcript</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {transcripts.map((tx) => (
              <div
                key={tx.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <h3 className="font-display text-base font-semibold truncate">{tx.title}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
                    <span>{tx.lineCount} lines</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{tx.processingStatus}</span>
                    {tx.processingStatus === 'completed' && tx.itemCount !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {tx.itemCount} extracted ({tx.approvedCount ?? 0} approved)
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Updated {formatShortDate(tx.updatedAt)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0 w-full sm:w-auto">
                  {tx.processingStatus === 'completed' && (
                    <button
                      type="button"
                      disabled={downloadingId === tx.id}
                      onClick={() => void handleExportTranscript(tx.id)}
                      className="btn-3d-secondary flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 rounded-xl px-3.5 min-h-[42px] sm:min-h-0 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      {downloadingId === tx.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
                      ) : (
                        <Download className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                      )}
                      <span>Export DOCX</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        tx.processingStatus === 'completed'
                          ? { view: 'review', transcriptId: tx.id }
                          : { view: 'processing', transcriptId: tx.id },
                      )
                    }
                    className="btn-3d-primary flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 rounded-xl px-4 min-h-[42px] sm:min-h-0 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    <span>
                      {tx.processingStatus === 'completed' ? 'Open Review' : 'Analyze Transcript'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Edit Project Modal */}
      {editingProject && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090D16]/70 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />
            <h2 className="font-display text-xl font-bold">Edit Project</h2>
            <form onSubmit={handleSaveProject} className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5">Project Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5">Description</label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProject(false)}
                  className="btn-3d-secondary w-full sm:w-auto justify-center inline-flex items-center rounded-xl px-4 min-h-[44px] py-2 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProject}
                  className="btn-3d-primary w-full sm:w-auto justify-center inline-flex items-center rounded-xl px-4 min-h-[44px] py-2 text-sm font-semibold cursor-pointer"
                >
                  {savingProject ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Project Confirmation */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090D16]/70 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />
            <h2 className="font-display text-xl font-bold">Delete Project</h2>
            <p className="mt-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
              Permanently delete <strong>{project.name}</strong> and all transcripts inside it?
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="btn-3d-secondary w-full sm:w-auto justify-center inline-flex items-center rounded-xl px-4 min-h-[44px] py-2 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingProject}
                onClick={() => void handleDeleteProject()}
                className="w-full sm:w-auto justify-center inline-flex items-center rounded-xl bg-[#E11D48] px-4 min-h-[44px] py-2 text-sm font-semibold text-white cursor-pointer"
              >
                {deletingProject ? 'Deleting...' : 'Delete Project'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
