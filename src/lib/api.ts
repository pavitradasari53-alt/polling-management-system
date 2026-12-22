import type { AuditEntry, DashboardData, Poll, PollFormPayload, VotePayload } from '../types';

const VOTER_KEY_STORAGE = 'polldesk_voter_token_v1';

export function getVoterKey(): string {
  try {
    let token = window.localStorage.getItem(VOTER_KEY_STORAGE);
    if (!token) {
      const bytes = new Uint8Array(12);
      window.crypto.getRandomValues(bytes);
      token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      window.localStorage.setItem(VOTER_KEY_STORAGE, token);
    }
    return token;
  } catch {
    return 'session-browser-voter';
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const voterKey = getVoterKey();
  const headers = new Headers(options.headers);
  headers.set('X-Voter-Key', voterKey);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody && typeof errBody.error === 'string') {
        message = errBody.error;
      }
    } catch {
      // Ignore parse error and keep fallback message
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
}

export const api = {
  getDashboard(): Promise<DashboardData> {
    return request<DashboardData>('/api/dashboard');
  },

  listPolls(params: {
    status?: string;
    category?: string;
    search?: string;
    sort?: string;
  }): Promise<{ polls: Poll[]; count: number }> {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.category && params.category !== 'all') query.set('category', params.category);
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.sort) query.set('sort', params.sort);
    const qs = query.toString();
    return request<{ polls: Poll[]; count: number }>(`/api/polls${qs ? `?${qs}` : ''}`);
  },

  getPoll(pollId: string): Promise<{ poll: Poll }> {
    return request<{ poll: Poll }>(`/api/polls/${encodeURIComponent(pollId)}`);
  },

  createPoll(payload: PollFormPayload): Promise<{ poll: Poll }> {
    return request<{ poll: Poll }>('/api/polls', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updatePoll(pollId: string, payload: Partial<PollFormPayload> & { actor?: string }): Promise<{ poll: Poll }> {
    return request<{ poll: Poll }>(`/api/polls/${encodeURIComponent(pollId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deletePoll(pollId: string): Promise<{ deleted: boolean; id: string }> {
    return request<{ deleted: boolean; id: string }>(`/api/polls/${encodeURIComponent(pollId)}`, {
      method: 'DELETE',
    });
  },

  duplicatePoll(pollId: string): Promise<{ poll: Poll }> {
    return request<{ poll: Poll }>(`/api/polls/${encodeURIComponent(pollId)}/duplicate`, {
      method: 'POST',
    });
  },

  submitVote(pollId: string, payload: VotePayload): Promise<{ updated: boolean; poll: Poll }> {
    return request<{ updated: boolean; poll: Poll }>(`/api/polls/${encodeURIComponent(pollId)}/vote`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, voterKey: getVoterKey() }),
    });
  },

  getAudit(pollId?: string, limit = 80): Promise<{ logs: AuditEntry[] }> {
    const query = new URLSearchParams({ limit: String(limit) });
    if (pollId) query.set('poll_id', pollId);
    return request<{ logs: AuditEntry[] }>(`/api/audit?${query.toString()}`);
  },

  resetDemo(): Promise<{ reset: boolean }> {
    return request<{ reset: boolean }>('/api/reset-demo', { method: 'POST' });
  },

  pollExportUrl(pollId: string): string {
    return `/api/polls/${encodeURIComponent(pollId)}/export`;
  },

  summaryExportUrl(): string {
    return '/api/export/summary';
  },
};
