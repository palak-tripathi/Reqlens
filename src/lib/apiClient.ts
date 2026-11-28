import type {
  ApiKeySummary,
  AskAgentRequest,
  AskAgentResponse,
  AudioTranscribeResponse,
  AuthProvidersStatus,
  DashboardSummary,
  ExecutiveSummaryResponse,
  ExtractedItemRecord,
  HealthStatus,
  NumberedLine,
  ProjectSummary,
  PublicAnalyzePreviewResponse,
  ReviewStatus,
  TranscriptDetailResponse,
  TranscriptRecord,
  User,
  WebhookDispatchResponse,
  WebhookSummary,
} from '../types/reqlens';
import {
  buildOfflineJsonBlob,
  handleOfflineFallbackRequest,
  isOfflineDemoMode,
} from '../utils/offlineFallback';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'ApiClientError';
  }
}

// Held strictly in JS memory (never localStorage or sessionStorage)
let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

const SHORT_CACHE_TTL_MS = 20_000;
const DETAIL_CACHE_TTL_MS = 60_000;

const justCreatedTranscripts = new Map<string, TranscriptRecord>();
const transcriptDetailCache = new Map<
  string,
  { data: TranscriptDetailResponse; ts: number }
>();
let dashboardCache: { data: DashboardSummary; ts: number } | null = null;
let projectsCache: { data: { projects: ProjectSummary[] }; ts: number } | null = null;
const projectTranscriptsCache = new Map<
  string,
  { data: { project: ProjectSummary; transcripts: TranscriptRecord[] }; ts: number }
>();
const inFlightGets = new Map<string, Promise<unknown>>();

function dedupeGet<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightGets.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fetcher().finally(() => {
    inFlightGets.delete(key);
  });
  inFlightGets.set(key, promise);
  return promise;
}

export function clearApiCache(): void {
  justCreatedTranscripts.clear();
  transcriptDetailCache.clear();
  dashboardCache = null;
  projectsCache = null;
  projectTranscriptsCache.clear();
  inFlightGets.clear();
}

export function getCachedDashboard(): DashboardSummary | null {
  if (!dashboardCache) return null;
  if (Date.now() - dashboardCache.ts > SHORT_CACHE_TTL_MS) {
    dashboardCache = null;
    return null;
  }
  return dashboardCache.data;
}

export function getCachedProjects(): { projects: ProjectSummary[] } | null {
  if (!projectsCache) return null;
  if (Date.now() - projectsCache.ts > SHORT_CACHE_TTL_MS) {
    projectsCache = null;
    return null;
  }
  return projectsCache.data;
}

export function getCachedProjectTranscripts(
  projectId: string,
): { project: ProjectSummary; transcripts: TranscriptRecord[] } | null {
  const entry = projectTranscriptsCache.get(projectId);
  if (!entry) return null;
  if (Date.now() - entry.ts > SHORT_CACHE_TTL_MS) {
    projectTranscriptsCache.delete(projectId);
    return null;
  }
  return entry.data;
}

export function consumeJustCreatedTranscript(transcriptId: string): TranscriptRecord | null {
  const entry = justCreatedTranscripts.get(transcriptId) ?? null;
  if (entry) {
    justCreatedTranscripts.delete(transcriptId);
  }
  return entry;
}

export function getCachedTranscriptDetail(
  transcriptId: string,
): TranscriptDetailResponse | null {
  const entry = transcriptDetailCache.get(transcriptId);
  if (!entry) return null;
  if (Date.now() - entry.ts > DETAIL_CACHE_TTL_MS) {
    transcriptDetailCache.delete(transcriptId);
    return null;
  }
  return entry.data;
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (isOfflineDemoMode()) {
    return handleOfflineFallbackRequest<T>(path, options);
  }

  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'ReqLens-Client');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    // Only fall back when the backend is genuinely unreachable (network/offline)
    return handleOfflineFallbackRequest<T>(path, options);
  }

  if (
    response.status === 401 &&
    path !== '/auth/login' &&
    path !== '/auth/signup' &&
    path !== '/auth/firebase-session' &&
    path !== '/auth/me' &&
    path !== '/auth/session'
  ) {
    inMemoryToken = null;
    clearApiCache();
    onUnauthorizedCallback?.();
  }

  if (!response.ok) {
    // If Vite dev proxy has no backend running, response is often 502/504 without JSON error payload
    const contentType = response.headers.get('content-type') || '';
    if ((response.status === 502 || response.status === 504) && !contentType.includes('application/json')) {
      return handleOfflineFallbackRequest<T>(path, options);
    }

    let message = `Request failed (${response.status})`;
    let code = 'API_ERROR';
    try {
      const data = (await response.json()) as { error?: { message?: string; code?: string } };
      if (data?.error?.message) message = data.error.message;
      if (data?.error?.code) code = data.error.code;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiClientError(message, response.status, code);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  getHealth: () => apiRequest<HealthStatus>('/health'),

  analyzePublicPreview: (transcriptText: string) =>
    apiRequest<PublicAnalyzePreviewResponse>('/public/analyze-preview', {
      method: 'POST',
      body: JSON.stringify({ transcriptText }),
    }),

  getAuthProviders: () => apiRequest<AuthProvidersStatus>('/auth/providers'),

  getSession: () =>
    apiRequest<{ authenticated: boolean; user: User | null; token: string | null }>('/auth/session'),

  getMe: () => apiRequest<{ user: User; token: string }>('/auth/me'),

  loginWithFirebaseToken: (idToken: string, rememberSession = true) =>
    apiRequest<{ user: User; token: string }>('/auth/firebase-session', {
      method: 'POST',
      body: JSON.stringify({ idToken, rememberSession }),
    }),

  signup: (payload: { email: string; password: string; displayName: string }) =>
    apiRequest<{ user: User; token: string }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<{ user: User; token: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () =>
    apiRequest<{ success: boolean }>('/auth/logout', {
      method: 'POST',
    }),

  forgotPassword: (email: string) =>
    apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (payload: { token: string; newPassword: string }) =>
    apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProfile: (payload: { displayName: string }) =>
    apiRequest<{ user: User }>('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiRequest<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  async getDashboard(): Promise<DashboardSummary> {
    const cached = getCachedDashboard();
    if (cached) return cached;
    return dedupeGet('dashboard', async () => {
      const data = await apiRequest<DashboardSummary>('/dashboard');
      dashboardCache = { data, ts: Date.now() };
      return data;
    });
  },

  async listProjects(): Promise<{ projects: ProjectSummary[] }> {
    const cached = getCachedProjects();
    if (cached) return cached;
    return dedupeGet('projects', async () => {
      const data = await apiRequest<{ projects: ProjectSummary[] }>('/projects');
      projectsCache = { data, ts: Date.now() };
      return data;
    });
  },

  async createProject(payload: { name: string; description: string }) {
    const res = await apiRequest<{ project: ProjectSummary }>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    dashboardCache = null;
    projectsCache = null;
    return res;
  },

  async updateProject(projectId: string, payload: { name?: string; description?: string }) {
    const res = await apiRequest<{ project: ProjectSummary }>(`/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    dashboardCache = null;
    projectsCache = null;
    projectTranscriptsCache.delete(projectId);
    for (const [txId, entry] of transcriptDetailCache.entries()) {
      if (entry.data.project.id === projectId) {
        transcriptDetailCache.set(txId, {
          ...entry,
          data: { ...entry.data, project: res.project },
        });
      }
    }
    return res;
  },

  async deleteProject(projectId: string) {
    const res = await apiRequest<{ deleted: boolean }>(`/projects/${projectId}`, {
      method: 'DELETE',
    });
    dashboardCache = null;
    projectsCache = null;
    projectTranscriptsCache.delete(projectId);
    for (const [txId, entry] of transcriptDetailCache.entries()) {
      if (entry.data.project.id === projectId) {
        transcriptDetailCache.delete(txId);
      }
    }
    return res;
  },

  async listProjectTranscripts(projectId: string) {
    const cached = getCachedProjectTranscripts(projectId);
    if (cached) return cached;
    return dedupeGet(`project-tx:${projectId}`, async () => {
      const data = await apiRequest<{ project: ProjectSummary; transcripts: TranscriptRecord[] }>(
        `/projects/${projectId}/transcripts`,
      );
      projectTranscriptsCache.set(projectId, { data, ts: Date.now() });
      return data;
    });
  },

  transcribeAudio: (payload: { audioBase64: string; mimeType: string }) =>
    apiRequest<AudioTranscribeResponse>('/transcripts/transcribe-audio', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  async createTranscript(payload: {
    projectId: string;
    title: string;
    originalText: string;
  }) {
    const res = await apiRequest<{ transcript: TranscriptRecord }>('/transcripts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    justCreatedTranscripts.set(res.transcript.id, res.transcript);
    dashboardCache = null;
    projectsCache = null;
    projectTranscriptsCache.delete(payload.projectId);
    return res;
  },

  async getTranscriptDetail(transcriptId: string) {
    return dedupeGet(`tx-detail:${transcriptId}`, async () => {
      const data = await apiRequest<TranscriptDetailResponse>(`/transcripts/${transcriptId}`);
      transcriptDetailCache.set(transcriptId, { data, ts: Date.now() });
      return data;
    });
  },

  async extractTranscript(transcriptId: string) {
    const res = await apiRequest<{
      transcript: TranscriptRecord;
      project?: ProjectSummary;
      items: ExtractedItemRecord[];
      lines: NumberedLine[];
    }>(`/transcripts/${transcriptId}/extract`, {
      method: 'POST',
    });
    if (res.project) {
      transcriptDetailCache.set(transcriptId, {
        data: {
          transcript: res.transcript,
          project: res.project,
          items: res.items,
          lines: res.lines,
        },
        ts: Date.now(),
      });
    } else {
      transcriptDetailCache.delete(transcriptId);
    }
    dashboardCache = null;
    projectsCache = null;
    projectTranscriptsCache.delete(res.transcript.projectId);
    return res;
  },

  async updateItem(
    itemId: string,
    payload: {
      reviewStatus?: ReviewStatus;
      sourceLines?: number[];
      itemData?: Record<string, unknown>;
    },
  ) {
    const res = await apiRequest<{ item: ExtractedItemRecord }>(`/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    dashboardCache = null;
    const cached = transcriptDetailCache.get(res.item.transcriptId);
    if (cached) {
      transcriptDetailCache.set(res.item.transcriptId, {
        ts: Date.now(),
        data: {
          ...cached.data,
          items: cached.data.items.map((it) => (it.id === res.item.id ? res.item : it)),
        },
      });
    }
    return res;
  },

  async downloadDocx(transcriptId: string): Promise<{ blob: Blob; filename: string }> {
    if (isOfflineDemoMode()) {
      return buildOfflineJsonBlob(transcriptId);
    }

    const headers = new Headers();
    headers.set('X-Requested-With', 'ReqLens-Client');
    if (inMemoryToken) {
      headers.set('Authorization', `Bearer ${inMemoryToken}`);
    }

    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/transcripts/${transcriptId}/export`, {
        method: 'GET',
        headers,
        credentials: 'include',
      });
    } catch {
      throw new ApiClientError(
        'Word (.docx) export requires the ReqLens backend server to be running. Use Export JSON for offline previews.',
        503,
        'OFFLINE_EXPORT_UNAVAILABLE',
      );
    }

    if (response.status === 401) {
      inMemoryToken = null;
      onUnauthorizedCallback?.();
      throw new ApiClientError('Session expired. Please sign in again.', 401, 'UNAUTHORIZED');
    }

    if (!response.ok) {
      let message = 'Unable to export DOCX file.';
      try {
        const data = (await response.json()) as { error?: { message?: string } };
        if (data?.error?.message) message = data.error.message;
      } catch {
        // ignore
      }
      throw new ApiClientError(message, response.status, 'EXPORT_ERROR');
    }

    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);
    const filename = match?.[1] || 'ReqLens_Specification.docx';
    const blob = await response.blob();
    return { blob, filename };
  },

  async downloadJson(transcriptId: string): Promise<{ blob: Blob; filename: string }> {
    if (isOfflineDemoMode()) {
      return buildOfflineJsonBlob(transcriptId);
    }

    const headers = new Headers();
    headers.set('X-Requested-With', 'ReqLens-Client');
    if (inMemoryToken) {
      headers.set('Authorization', `Bearer ${inMemoryToken}`);
    }

    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/transcripts/${transcriptId}/export-json`, {
        method: 'GET',
        headers,
        credentials: 'include',
      });
    } catch {
      return buildOfflineJsonBlob(transcriptId);
    }

    if (response.status === 401) {
      inMemoryToken = null;
      onUnauthorizedCallback?.();
      throw new ApiClientError('Session expired. Please sign in again.', 401, 'UNAUTHORIZED');
    }

    if (!response.ok) {
      throw new ApiClientError('Unable to export JSON specification.', response.status, 'EXPORT_ERROR');
    }

    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);
    const filename = match?.[1] || 'ReqLens_Specification.json';
    const blob = await response.blob();
    return { blob, filename };
  },

  generateTranscriptSummary: (transcriptId: string) =>
    apiRequest<ExecutiveSummaryResponse>(`/transcripts/${transcriptId}/summary`, {
      method: 'POST',
    }),

  askAgent: (payload: AskAgentRequest) =>
    apiRequest<AskAgentResponse>('/agent/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listApiKeys: () => apiRequest<{ keys: ApiKeySummary[] }>('/keys'),

  createApiKey: (name: string) =>
    apiRequest<{ apiKey: ApiKeySummary; secretKey: string }>('/keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  deleteApiKey: (keyId: string) =>
    apiRequest<{ deleted: boolean }>(`/keys/${keyId}`, {
      method: 'DELETE',
    }),

  listWebhooks: () => apiRequest<{ webhooks: WebhookSummary[] }>('/webhooks'),

  createWebhook: (payload: {
    name: string;
    targetUrl: string;
    headerName?: string;
    secret?: string;
  }) =>
    apiRequest<{ webhook: WebhookSummary }>('/webhooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteWebhook: (webhookId: string) =>
    apiRequest<{ deleted: boolean }>(`/webhooks/${webhookId}`, {
      method: 'DELETE',
    }),

  dispatchWebhook: (webhookId: string, transcriptId: string) =>
    apiRequest<WebhookDispatchResponse>(`/webhooks/${webhookId}/dispatch`, {
      method: 'POST',
      body: JSON.stringify({ transcriptId }),
    }),
};
