import {
  AlertCircle,
  ArrowRight,
  Bot,
  Clock,
  FileText,
  FolderPlus,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useMountedRef } from '../hooks/useMountedRef';
import { apiClient, ApiClientError, getCachedDashboard } from '../lib/apiClient';
import type { DashboardSummary, ProjectSummary } from '../types/reqlens';
import { sanitizePlainText } from '../utils/sanitize';
import { formatShortDate } from '../utils/transcript';
import type { AppRoute } from './Navbar';

interface MainDashboardProps {
  searchQuery?: string;
  onNavigate: (next: AppRoute) => void;
}

export function MainDashboard({ searchQuery = '', onNavigate }: MainDashboardProps) {
  const mountedRef = useMountedRef();
  const [summary, setSummary] = useState<DashboardSummary | null>(() => getCachedDashboard());
  const [loading, setLoading] = useState(() => !getCachedDashboard());
  const [error, setError] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');
  const [submittingCreate, setSubmittingCreate] = useState(false);

  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const [renamingProject, setRenamingProject] = useState<ProjectSummary | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renameDesc, setRenameDesc] = useState('');
  const [deletingProject, setDeletingProject] = useState<ProjectSummary | null>(null);

  const loadDashboard = useCallback(async (background = false) => {
    if (!background) {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await apiClient.getDashboard();
      if (mountedRef.current) {
        setSummary(data);
        void apiClient.listProjects().catch(() => {});
      }
    } catch (err) {
      if (mountedRef.current && !background) {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load dashboard data.',
        );
      }
    } finally {
      if (mountedRef.current && !background) setLoading(false);
    }
  }, [mountedRef]);

  useEffect(() => {
    const cached = getCachedDashboard();
    if (cached) {
      setSummary(cached);
      setLoading(false);
      void apiClient.listProjects().catch(() => {});
      return;
    }
    void loadDashboard(false);
  }, [loadDashboard]);

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = sanitizePlainText(projectName, 120);
    const cleanedDesc = sanitizePlainText(projectDesc, 500);
    if (cleanedName.length < 2) return;
    setSubmittingCreate(true);
    setError(null);
    try {
      const res = await apiClient.createProject({
        name: cleanedName,
        description: cleanedDesc,
      });
      if (!mountedRef.current) return;
      setShowCreateModal(false);
      setProjectName('');
      setProjectDesc('');
      onNavigate({ view: 'project-workspace', projectId: res.project.id });
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to create project.');
      }
    } finally {
      if (mountedRef.current) setSubmittingCreate(false);
    }
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = sanitizePlainText(renameName, 120);
    const cleanedDesc = sanitizePlainText(renameDesc, 500);
    if (!renamingProject || cleanedName.length < 2) return;
    try {
      await apiClient.updateProject(renamingProject.id, {
        name: cleanedName,
        description: cleanedDesc,
      });
      if (!mountedRef.current) return;
      setRenamingProject(null);
      await loadDashboard();
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to rename project.');
      }
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingProject) return;
    try {
      await apiClient.deleteProject(deletingProject.id);
      if (!mountedRef.current) return;
      setDeletingProject(null);
      await loadDashboard();
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to delete project.');
      }
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1280px] px-6 py-10 space-y-6">
        <div className="h-32 rounded-2xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const stats = summary?.stats ?? {
    totalProjects: 0,
    totalTranscripts: 0,
    totalExtractedItems: 0,
    pendingReviews: 0,
    approvedItems: 0,
  };

  const q = searchQuery.trim().toLowerCase();
  const recentProjects = (summary?.recentProjects ?? []).filter((p) =>
    q ? p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) : true,
  );
  const recentActivity = summary?.recentActivity ?? [];

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6 py-5 sm:py-8 space-y-6 sm:space-y-8">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-[#F43F5E]/40 bg-[#FFE4E6]/85 dark:bg-[#3B1D2A]/85 p-3.5 sm:p-4 text-sm"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#BE123C] dark:text-[#FDA4AF]" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => void loadDashboard()} className="underline text-xs shrink-0">
            Retry
          </button>
        </div>
      )}

      {/* Main Welcome Area */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="surface-clay rounded-2xl sm:rounded-3xl p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6"
      >
        <div>
          <h1 className="font-display text-xl sm:text-3xl font-extrabold tracking-tight">
            Good to see you again.
          </h1>
          <p className="mt-1 sm:mt-1.5 text-sm sm:text-base text-[#475569] dark:text-[#94A3B8]">
            Turn your meeting conversations into clear, verified requirements.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="btn-3d-primary col-span-2 sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl px-4 sm:px-5 min-h-[44px] py-2.5 text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Create New Project</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ view: 'new-transcript' })}
            className="btn-3d-secondary inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-2xl px-3 sm:px-5 min-h-[44px] py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <Upload className="h-4 w-4 shrink-0 text-[#0284C7] dark:text-[#38BDF8]" />
            <span className="truncate">Analyze Transcript</span>
          </button>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('reqlens:open-global-agent'))}
            className="btn-3d-secondary inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-2xl px-3 sm:px-5 min-h-[44px] py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <Bot className="h-4 w-4 shrink-0 text-[#4F46E5] dark:text-[#818CF8]" />
            <span className="truncate">Ask AI Agent</span>
          </button>
        </div>
      </motion.section>

      {/* Real Database Metrics */}
      <section aria-label="Workspace statistics" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { label: 'Total Projects', value: stats.totalProjects, tone: 'bg-[#E0E7FF] dark:bg-[#6366F1]/20 border border-[#6366F1]/25' },
          { label: 'Total Transcripts', value: stats.totalTranscripts, tone: 'bg-[#E0F2FE] dark:bg-[#38BDF8]/16 border border-[#38BDF8]/30' },
          { label: 'Requirements', value: stats.totalExtractedItems, tone: 'bg-[#D1FAE5] dark:bg-[#11302A] border border-emerald-400/25' },
          { label: 'Pending Reviews', value: stats.pendingReviews, tone: 'bg-[#FEF3C7] dark:bg-[#362B16] border border-amber-400/25' },
        ].map((metric) => (
          <div
            key={metric.label}
            className="surface-clay rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-2.5 sm:gap-4"
          >
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-medium text-[#475569] dark:text-[#94A3B8] truncate">
                {metric.label}
              </p>
              <p className="mt-1 sm:mt-1.5 font-display text-xl sm:text-2xl font-extrabold tabular-nums">
                {metric.value}
              </p>
            </div>
            <div className={`h-8 w-8 sm:h-10 sm:w-10 shrink-0 rounded-xl shadow-inner ${metric.tone}`} />
          </div>
        ))}
      </section>

      {/* First-Time User Welcome State OR Populated Projects + Activity */}
      {stats.totalProjects === 0 ? (
        <section className="surface-clay rounded-3xl p-8 sm:p-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-4">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#E0E7FF] dark:bg-[#38BDF8]/15 text-[#4F46E5] dark:text-[#38BDF8] border border-[#4F46E5]/20 dark:border-[#38BDF8]/25">
                <FolderPlus className="h-5 w-5" />
              </div>
              <h2 className="font-display text-2xl font-bold tracking-tight [text-wrap:balance]">
                Let&apos;s turn your first meeting into something meaningful.
              </h2>
              <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Create a workspace project to organize your transcripts. ReqLens extracts
                functional requirements, user stories, open questions, and stakeholders while
                keeping every item linked to its exact transcript line.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="btn-3d-primary inline-flex items-center gap-2 rounded-2xl px-6 py-3 text-sm font-semibold cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Your First Project</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 grid grid-cols-1 gap-3">
              {[
                {
                  step: '1',
                  title: 'Create a project',
                  desc: 'Name your initiative or product stream so transcripts stay grouped cleanly.',
                  tone: 'bg-[#E0E7FF] dark:bg-[#6366F1]/25 text-[#3730A3] dark:text-[#E0E7FF]',
                },
                {
                  step: '2',
                  title: 'Add a meeting transcript',
                  desc: 'Paste call notes or drop in a .txt file with automatic line numbering.',
                  tone: 'bg-[#E0F2FE] dark:bg-[#38BDF8]/18 text-[#0284C7] dark:text-[#38BDF8]',
                },
                {
                  step: '3',
                  title: 'Let ReqLens organize the requirements',
                  desc: 'Review line-level evidence, edit or approve items, and export a Word spec.',
                  tone: 'bg-[#D1FAE5] dark:bg-[#11302A] text-[#059669] dark:text-[#34D399]',
                },
              ].map((s) => (
                <div
                  key={s.step}
                  className="surface-neu flex items-start gap-4 rounded-xl p-4"
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${s.tone}`}
                  >
                    {s.step}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold">{s.title}</h3>
                    <p className="mt-0.5 text-xs text-[#475569] dark:text-[#94A3B8]">{s.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Recent Projects */}
          <section className="lg:col-span-8 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Recent Projects</h2>
              <button
                type="button"
                onClick={() => onNavigate({ view: 'projects' })}
                className="text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline"
              >
                View All Projects →
              </button>
            </div>

            {recentProjects.length === 0 ? (
              <div className="surface-clay rounded-2xl p-8 text-center text-sm text-[#475569] dark:text-[#94A3B8]">
                No projects match "{searchQuery}".
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {recentProjects.map((project) => {
                  const statusText =
                    project.transcriptCount === 0
                      ? 'No transcripts yet'
                      : project.pendingReviewCount > 0
                        ? `${project.pendingReviewCount} pending review`
                        : 'Reviewed';

                  return (
                    <div
                      key={project.id}
                      className="surface-clay relative rounded-2xl p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#38BDF8]/40"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-base font-semibold truncate">
                            {project.name}
                          </h3>
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              aria-label={`More actions for ${project.name}`}
                              onClick={() =>
                                setOpenMenuProjectId((cur) =>
                                  cur === project.id ? null : project.id,
                                )
                              }
                              className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg hover:bg-[#EBF0F7] dark:hover:bg-[#1B2640] cursor-pointer"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>

                            {openMenuProjectId === project.id && (
                              <div className="absolute right-0 mt-1 w-40 rounded-xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] p-1.5 shadow-lg z-20">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuProjectId(null);
                                    setRenamingProject(project);
                                    setRenameName(project.name);
                                    setRenameDesc(project.description);
                                  }}
                                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2.5 sm:py-1.5 text-sm sm:text-xs hover:bg-[#EBF0F7] dark:hover:bg-[#1B2640]"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  <span>Rename</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuProjectId(null);
                                    setDeletingProject(project);
                                  }}
                                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2.5 sm:py-1.5 text-sm sm:text-xs text-[#BE123C] dark:text-[#FDA4AF] hover:bg-[#FFE4E6] dark:hover:bg-[#3B1D2A]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        <p className="mt-1.5 text-xs text-[#475569] dark:text-[#94A3B8] line-clamp-2 min-h-[32px]">
                          {project.description || 'No description added.'}
                        </p>
                      </div>

                      <div className="border-t border-[var(--border-hairline)] pt-3 flex items-center justify-between gap-2">
                        <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
                          <span>
                            {project.transcriptCount}{' '}
                            {project.transcriptCount === 1 ? 'transcript' : 'transcripts'}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{statusText}</span>
                          <span aria-hidden="true"> · </span>
                          <span>Updated {formatShortDate(project.updatedAt)}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onNavigate({ view: 'project-workspace', projectId: project.id })
                          }
                          className="btn-3d-secondary inline-flex items-center gap-1 rounded-xl px-3.5 py-2 sm:py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>Open</span>
                          <ArrowRight className="h-3 w-3 text-[#0284C7] dark:text-[#38BDF8]" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent Activity */}
          <section className="lg:col-span-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Recent Activity</h2>
              <button
                type="button"
                onClick={() => onNavigate({ view: 'activity' })}
                className="text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] hover:underline"
              >
                See All →
              </button>
            </div>

            <div className="surface-clay rounded-2xl p-5">
              {recentActivity.length === 0 ? (
                <div className="py-8 text-center">
                  <Clock className="mx-auto h-6 w-6 text-[#475569] dark:text-[#94A3B8]" />
                  <p className="mt-2.5 text-sm font-medium">No activity yet</p>
                  <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8]">
                    Submit a transcript or review extracted items to see activity here.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {recentActivity.slice(0, 6).map((evt) => (
                    <button
                      key={evt.id}
                      type="button"
                      onClick={() =>
                        onNavigate(
                          evt.transcriptId
                            ? { view: 'review', transcriptId: evt.transcriptId }
                            : { view: 'project-workspace', projectId: evt.projectId },
                        )
                      }
                      className="w-full py-3 first:pt-0 last:pb-0 text-left hover:opacity-80 transition-opacity"
                    >
                      <p className="text-xs font-semibold truncate">{evt.title}</p>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
                        <span className="truncate">{evt.detail}</span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0">{formatShortDate(evt.timestamp)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Create Project Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-create-project-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div
              className="mx-auto mb-3.5 h-1.5 w-10 rounded-full bg-[#CBD5E1] dark:bg-[#334155] sm:hidden"
              aria-hidden="true"
            />
            <h2 id="dash-create-project-title" className="font-display text-xl font-bold">
              Create New Project
            </h2>
            <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8]">
              Projects group related meeting transcripts and requirement reviews.
            </p>
            <form onSubmit={handleCreateProject} className="mt-5 space-y-4">
              <div>
                <label htmlFor="dash-project-name" className="block text-sm font-medium mb-1.5">
                  Project Name
                </label>
                <input
                  id="dash-project-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Customer Onboarding Portal"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="dash-project-desc" className="block text-sm font-medium mb-1.5">
                  Short Description
                </label>
                <textarea
                  id="dash-project-desc"
                  rows={3}
                  maxLength={500}
                  value={projectDesc}
                  onChange={(e) => setProjectDesc(e.target.value)}
                  placeholder="Discovery sessions and compliance sign-off requirements."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-3d-secondary w-full sm:w-auto min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCreate}
                  className="btn-3d-primary inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
                >
                  {submittingCreate && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Create Project</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Project Modal */}
      {renamingProject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-rename-project-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div
              className="mx-auto mb-3.5 h-1.5 w-10 rounded-full bg-[#CBD5E1] dark:bg-[#334155] sm:hidden"
              aria-hidden="true"
            />
            <h2 id="dash-rename-project-title" className="font-display text-xl font-bold">
              Edit Project
            </h2>
            <form onSubmit={handleRenameSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5">Project Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={renameName}
                  onChange={(e) => setRenameName(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1.5">Description</label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={renameDesc}
                  onChange={(e) => setRenameDesc(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRenamingProject(null)}
                  className="btn-3d-secondary w-full sm:w-auto min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-3d-primary w-full sm:w-auto min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Project Confirmation Modal */}
      {deletingProject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-delete-project-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div
              className="mx-auto mb-3.5 h-1.5 w-10 rounded-full bg-[#CBD5E1] dark:bg-[#334155] sm:hidden"
              aria-hidden="true"
            />
            <h2 id="dash-delete-project-title" className="font-display text-xl font-bold">
              Delete Project
            </h2>
            <p className="mt-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
              Are you sure you want to delete{' '}
              <strong className="text-[#0F172A] dark:text-[#F1F5F9]">
                {deletingProject.name}
              </strong>
              ? All transcripts and extracted requirements inside it will be permanently removed.
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setDeletingProject(null)}
                className="btn-3d-secondary w-full sm:w-auto min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteConfirm()}
                className="w-full sm:w-auto min-h-[44px] rounded-xl bg-[#E11D48] px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                Delete Project
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
