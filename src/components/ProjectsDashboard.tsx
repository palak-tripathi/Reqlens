import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FolderOpen,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useDebounce } from '../hooks/useDebounce';
import { useMountedRef } from '../hooks/useMountedRef';
import {
  apiClient,
  ApiClientError,
  getCachedProjects,
  getCachedProjectTranscripts,
} from '../lib/apiClient';
import type { ProjectSummary, TranscriptRecord } from '../types/reqlens';
import { sanitizePlainText } from '../utils/sanitize';
import { formatShortDate } from '../utils/transcript';
import type { AppRoute } from './Navbar';

interface ProjectsDashboardProps {
  initialSelectedProjectId?: string;
  externalSearch?: string;
  onNavigate: (next: AppRoute) => void;
}

type SortOption = 'updated_desc' | 'name_asc' | 'transcripts_desc';

export function ProjectsDashboard({
  initialSelectedProjectId,
  externalSearch = '',
  onNavigate,
}: ProjectsDashboardProps) {
  const mountedRef = useMountedRef();
  const [projects, setProjects] = useState<ProjectSummary[]>(
    () => getCachedProjects()?.projects ?? [],
  );
  const [loading, setLoading] = useState(() => !getCachedProjects());
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(externalSearch);
  const debouncedSearch = useDebounce(searchQuery, 150);
  const [sortBy, setSortBy] = useState<SortOption>('updated_desc');

  // Selected project & transcripts
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    initialSelectedProjectId ?? null,
  );
  const [transcripts, setTranscripts] = useState<TranscriptRecord[]>(() =>
    initialSelectedProjectId
      ? getCachedProjectTranscripts(initialSelectedProjectId)?.transcripts ?? []
      : [],
  );
  const [loadingTranscripts, setLoadingTranscripts] = useState(false);

  // Create modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Rename modal
  const [renamingProject, setRenamingProject] = useState<ProjectSummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameDescValue, setRenameDescValue] = useState('');
  const [submittingRename, setSubmittingRename] = useState(false);

  // Delete confirmation modal
  const [deletingProject, setDeletingProject] = useState<ProjectSummary | null>(null);
  const [submittingDelete, setSubmittingDelete] = useState(false);

  useEffect(() => {
    setSearchQuery(externalSearch);
  }, [externalSearch]);

  const loadProjects = useCallback(async () => {
    const cached = getCachedProjects();
    if (!cached) {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await apiClient.listProjects();
      if (!mountedRef.current) return;
      setProjects(data.projects);
      if (
        selectedProjectId &&
        !data.projects.some((p) => p.id === selectedProjectId)
      ) {
        setSelectedProjectId(null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load projects.');
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [mountedRef, selectedProjectId]);

  useEffect(() => {
    const cached = getCachedProjects();
    if (cached) {
      setProjects(cached.projects);
      setLoading(false);
      return;
    }
    void loadProjects();
  }, [loadProjects]);

  const loadTranscripts = useCallback(
    async (projectId: string) => {
      const cached = getCachedProjectTranscripts(projectId);
      if (cached) {
        setTranscripts(cached.transcripts);
        setLoadingTranscripts(false);
        return;
      }
      setLoadingTranscripts(true);
      try {
        const data = await apiClient.listProjectTranscripts(projectId);
        if (mountedRef.current) setTranscripts(data.transcripts);
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to load transcripts.');
        }
      } finally {
        if (mountedRef.current) setLoadingTranscripts(false);
      }
    },
    [mountedRef],
  );

  useEffect(() => {
    if (selectedProjectId) {
      void loadTranscripts(selectedProjectId);
    } else {
      setTranscripts([]);
    }
  }, [selectedProjectId, loadTranscripts]);

  const filteredProjects = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const list = q
      ? projects.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q),
        )
      : [...projects];

    list.sort((a, b) => {
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'transcripts_desc') return b.transcriptCount - a.transcriptCount;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    return list;
  }, [projects, debouncedSearch, sortBy]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = sanitizePlainText(newName, 120);
    const cleanedDesc = sanitizePlainText(newDesc, 500);
    if (cleanedName.length < 2) return;
    setSubmittingCreate(true);
    setError(null);
    try {
      const res = await apiClient.createProject({
        name: cleanedName,
        description: cleanedDesc,
      });
      if (!mountedRef.current) return;
      setProjects((prev) => [res.project, ...prev]);
      setSelectedProjectId(res.project.id);
      setShowCreateModal(false);
      setNewName('');
      setNewDesc('');
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to create project.');
      }
    } finally {
      if (mountedRef.current) setSubmittingCreate(false);
    }
  };

  const handleRenameProject = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = sanitizePlainText(renameValue, 120);
    const cleanedDesc = sanitizePlainText(renameDescValue, 500);
    if (!renamingProject || cleanedName.length < 2) return;
    setSubmittingRename(true);
    setError(null);
    try {
      const res = await apiClient.updateProject(renamingProject.id, {
        name: cleanedName,
        description: cleanedDesc,
      });
      if (!mountedRef.current) return;
      setProjects((prev) =>
        prev.map((p) => (p.id === res.project.id ? res.project : p)),
      );
      setRenamingProject(null);
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to update project.');
      }
    } finally {
      if (mountedRef.current) setSubmittingRename(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!deletingProject) return;
    setSubmittingDelete(true);
    setError(null);
    try {
      await apiClient.deleteProject(deletingProject.id);
      if (!mountedRef.current) return;
      setProjects((prev) => prev.filter((p) => p.id !== deletingProject.id));
      if (selectedProjectId === deletingProject.id) {
        setSelectedProjectId(null);
      }
      setDeletingProject(null);
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof ApiClientError ? err.message : 'Failed to delete project.');
      }
    } finally {
      if (mountedRef.current) setSubmittingDelete(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-65px)] bg-[#F4F7FB] dark:bg-[#090D16] py-5 sm:py-10 px-4 sm:px-6">
      <div className="mx-auto max-w-[1280px]">
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
              Projects
            </h1>
            <p className="mt-1 text-sm text-[#475569] dark:text-[#94A3B8]">
              Organize discovery transcripts and track requirements review progress.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() =>
                onNavigate({
                  view: 'new-transcript',
                  projectId: selectedProjectId ?? undefined,
                })
              }
              className="btn-3d-secondary inline-flex items-center justify-center gap-2 rounded-2xl px-3 sm:px-4 min-h-[44px] py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="h-4 w-4 text-[#0284C7] dark:text-[#38BDF8]" />
              <span>New Transcript</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="btn-3d-primary inline-flex items-center justify-center gap-2 rounded-2xl px-3 sm:px-4 min-h-[44px] py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Create Project</span>
            </button>
          </div>
        </div>

        {/* Search & Sort Controls */}
        <div className="mt-5 sm:mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569] dark:text-[#94A3B8]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects by name or description..."
              aria-label="Search projects"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] pl-10 pr-4 py-2.5 text-sm text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
            />
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="sort-projects"
              className="text-xs font-medium text-[#475569] dark:text-[#94A3B8] whitespace-nowrap"
            >
              Sort by
            </label>
            <select
              id="sort-projects"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] px-3 py-2 text-sm text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none"
            >
              <option value="updated_desc">Recently Updated</option>
              <option value="name_asc">Name (A–Z)</option>
              <option value="transcripts_desc">Most Transcripts</option>
            </select>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-[#F43F5E]/40 bg-[#FFE4E6]/80 dark:bg-[#3B1D2A]/85 px-4 py-3 text-sm text-[#BE123C] dark:text-[#FDA4AF]"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadProjects()}
              className="font-semibold underline whitespace-nowrap"
            >
              Retry
            </button>
          </div>
        )}

        {/* Main Content Grid */}
        {loading ? (
          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-40 rounded-2xl border border-[var(--border-hairline)] bg-[#FFFFFF] dark:bg-[#131B2E] p-6 animate-pulse"
              />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="surface-clay mt-10 rounded-3xl p-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#E0E7FF] dark:bg-[#1A2544] text-[#4F46E5] dark:text-[#38BDF8]">
              <FolderOpen className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-semibold">No projects yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#475569] dark:text-[#94A3B8]">
              Create your first project to organize meeting transcripts, run AI requirements
              extraction, and export Word specifications.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="btn-3d-primary mt-6 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Create Your First Project</span>
            </button>
          </div>
        ) : (
          <div className="mt-6 sm:mt-8 grid grid-cols-1 gap-6 lg:gap-8 lg:grid-cols-12 items-start">
            {/* Project List (hidden on mobile when inspecting a selected project) */}
            <div className={`lg:col-span-7 space-y-3 sm:space-y-4 ${selectedProject ? 'hidden lg:block' : 'block'}`}>
              {filteredProjects.length === 0 ? (
                <div className="surface-clay rounded-2xl p-8 text-center text-sm text-[#475569] dark:text-[#94A3B8]">
                  No projects match "{searchQuery}".
                </div>
              ) : (
                filteredProjects.map((project) => {
                  const isSelected = project.id === selectedProjectId;
                  return (
                    <div
                      key={project.id}
                      className={`surface-clay rounded-2xl transition-all p-4 sm:p-6 ${
                        isSelected
                          ? 'ring-2 ring-[#4F46E5]/55 dark:ring-[#38BDF8]/55'
                          : 'hover:-translate-y-0.5 hover:border-[#4F46E5]/30 dark:hover:border-[#38BDF8]/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3 sm:gap-4">
                        <button
                          type="button"
                          onClick={() => setSelectedProjectId(project.id)}
                          className="text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <h2 className="font-display text-base sm:text-lg font-semibold truncate">
                            {project.name}
                          </h2>
                          {project.description && (
                            <p className="mt-1 text-xs sm:text-sm text-[#475569] dark:text-[#94A3B8] line-clamp-2">
                              {project.description}
                            </p>
                          )}
                          <div className="mt-2.5 sm:mt-3 flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
                            <span>Created {formatShortDate(project.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {project.transcriptCount}{' '}
                              {project.transcriptCount === 1 ? 'transcript' : 'transcripts'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{project.pendingReviewCount} pending review</span>
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingProject(project);
                              setRenameValue(project.name);
                              setRenameDescValue(project.description);
                            }}
                            aria-label={`Rename ${project.name}`}
                            className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] hover:bg-[#EEF3F9] dark:hover:bg-[#1B2640] transition-colors cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingProject(project)}
                            aria-label={`Delete ${project.name}`}
                            className="flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] hover:bg-[#FFE4E6] dark:hover:bg-[#3B1D2A] text-[#BE123C] dark:text-[#FDA4AF] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Selected Project Transcripts Panel */}
            <div className={`lg:col-span-5 surface-clay rounded-2xl p-4 sm:p-6 ${selectedProject ? 'block' : 'hidden lg:block'}`}>
              {!selectedProject ? (
                <div className="py-10 text-center">
                  <p className="font-display text-base font-semibold">Select a project</p>
                  <p className="mt-1.5 text-sm text-[#475569] dark:text-[#94A3B8]">
                    Click any project on the left to inspect its transcripts or submit a new one.
                  </p>
                </div>
              ) : (
                <div>
                  <button
                    type="button"
                    onClick={() => setSelectedProjectId(null)}
                    className="lg:hidden mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5] dark:text-[#38BDF8] py-1"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>All Projects</span>
                  </button>

                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 border-b border-[var(--border-hairline)] pb-4">
                    <div className="min-w-0">
                      <h3 className="font-display text-lg font-semibold truncate">
                        {selectedProject.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
                        {selectedProject.completedCount} of {selectedProject.transcriptCount}{' '}
                        extracted
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate({
                            view: 'project-workspace',
                            projectId: selectedProject.id,
                          })
                        }
                        className="btn-3d-secondary inline-flex items-center justify-center gap-1 rounded-xl px-3 min-h-[40px] sm:min-h-0 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <span>Workspace</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate({
                            view: 'new-transcript',
                            projectId: selectedProject.id,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E0F2FE] dark:bg-[#122B42] border border-[#0284C7]/25 dark:border-[#38BDF8]/30 px-3 min-h-[40px] sm:min-h-0 py-1.5 text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Transcript</span>
                      </button>
                    </div>
                  </div>

                  {loadingTranscripts ? (
                    <div className="py-10 flex items-center justify-center text-sm text-[#475569] dark:text-[#94A3B8] gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[#4F46E5] dark:text-[#38BDF8]" />
                      <span>Loading transcripts...</span>
                    </div>
                  ) : transcripts.length === 0 ? (
                    <div className="py-10 text-center">
                      <p className="text-sm text-[#475569] dark:text-[#94A3B8]">
                        No transcripts submitted in this project yet.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate({
                            view: 'new-transcript',
                            projectId: selectedProject.id,
                          })
                        }
                        className="btn-3d-primary mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <span>Submit First Transcript</span>
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 divide-y divide-[var(--border-hairline)]">
                      {transcripts.map((t) => (
                        <div key={t.id} className="py-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{t.title}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
                              <span>{t.lineCount} lines</span>
                              <span aria-hidden="true">·</span>
                              <span className="capitalize">{t.processingStatus}</span>
                              {t.itemCount !== undefined && t.processingStatus === 'completed' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{t.itemCount} items</span>
                                </>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              onNavigate(
                                t.processingStatus === 'completed'
                                  ? { view: 'review', transcriptId: t.id }
                                  : { view: 'processing', transcriptId: t.id },
                              )
                            }
                            className="btn-3d-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span>
                              {t.processingStatus === 'completed' ? 'Review' : 'Process'}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Create Project Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-project-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090D16]/70 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />
            <h2 id="create-project-title" className="font-display text-xl font-bold">
              Create Project
            </h2>
            <form onSubmit={handleCreateProject} className="mt-5 space-y-4">
              <div>
                <label htmlFor="new-project-name" className="block text-sm font-medium mb-1.5">
                  Project Name
                </label>
                <input
                  id="new-project-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Customer Portal Redesign"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
              </div>
              <div>
                <label htmlFor="new-project-desc" className="block text-sm font-medium mb-1.5">
                  Description (Optional)
                </label>
                <textarea
                  id="new-project-desc"
                  rows={3}
                  maxLength={500}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Discovery workshops and stakeholder interviews for Q3 release."
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-3d-secondary w-full sm:w-auto justify-center inline-flex items-center rounded-xl px-4 min-h-[44px] py-2 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCreate}
                  className="btn-3d-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl px-4 min-h-[44px] py-2 text-sm font-semibold cursor-pointer"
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
          aria-labelledby="rename-project-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090D16]/70 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />
            <h2 id="rename-project-title" className="font-display text-xl font-bold">
              Edit Project
            </h2>
            <form onSubmit={handleRenameProject} className="mt-5 space-y-4">
              <div>
                <label htmlFor="rename-project-name" className="block text-sm font-medium mb-1.5">
                  Project Name
                </label>
                <input
                  id="rename-project-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
              </div>
              <div>
                <label htmlFor="rename-project-desc" className="block text-sm font-medium mb-1.5">
                  Description
                </label>
                <textarea
                  id="rename-project-desc"
                  rows={3}
                  maxLength={500}
                  value={renameDescValue}
                  onChange={(e) => setRenameDescValue(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[#EEF3F9] dark:bg-[#0C1220] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/35 dark:focus:ring-[#38BDF8]/40"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRenamingProject(null)}
                  className="btn-3d-secondary w-full sm:w-auto justify-center inline-flex items-center rounded-xl px-4 min-h-[44px] py-2 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRename}
                  className="btn-3d-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl px-4 min-h-[44px] py-2 text-sm font-semibold cursor-pointer"
                >
                  {submittingRename && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingProject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-project-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090D16]/70 backdrop-blur-xs p-0 sm:p-4"
        >
          <div className="surface-clay w-full max-w-md rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-h-[90dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3" />
            <h2 id="delete-project-title" className="font-display text-xl font-bold">
              Delete Project
            </h2>
            <p className="mt-2.5 text-sm text-[#475569] dark:text-[#94A3B8]">
              Are you sure you want to delete{' '}
              <strong className="text-[#0F172A] dark:text-[#F1F5F9]">
                {deletingProject.name}
              </strong>
              ? This will permanently delete all transcripts and extracted items inside it.
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setDeletingProject(null)}
                className="btn-3d-secondary w-full sm:w-auto justify-center inline-flex items-center rounded-xl px-4 min-h-[44px] py-2 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingDelete}
                onClick={() => void handleDeleteProject()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#E11D48] px-4 min-h-[44px] py-2 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
              >
                {submittingDelete && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Delete Project</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
