/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  History,
  LayoutDashboard,
  Menu,
  Plus,
  X,
} from 'lucide-react';
import { api } from './lib/api';
import type {
  AppView,
  AuditEntry,
  DashboardData,
  Poll,
  PollFormPayload,
  PollStatus,
  VotePayload,
} from './types';
import { OverviewView } from './components/OverviewView';
import { PollsView } from './components/PollsView';
import { PollFormView } from './components/PollFormView';
import { PollDetailView } from './components/PollDetailView';
import { ReportsView } from './components/ReportsView';
import { AuditView } from './components/AuditView';

interface ToastState {
  id: number;
  kind: 'success' | 'error';
  message: string;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'polls', label: 'Polls', icon: ClipboardList },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'audit', label: 'Audit Log', icon: History },
];

export default function App() {
  const [view, setView] = useState<AppView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);

  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollsLoading, setPollsLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('newest');

  const [selectedPollId, setSelectedPollId] = useState<string | null>(null);
  const [selectedPoll, setSelectedPoll] = useState<Poll | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'vote' | 'results'>('vote');
  const [editingPoll, setEditingPoll] = useState<Poll | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const [apiError, setApiError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', message: string) => {
    const id = Date.now();
    setToast({ id, kind, message });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3600);
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const data = await api.getDashboard();
      setDashboard(data);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to reach polling backend.');
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  const loadPolls = useCallback(async () => {
    setPollsLoading(true);
    try {
      const res = await api.listPolls({
        status: statusFilter,
        category: categoryFilter,
        search: searchQuery,
        sort: sortBy,
      });
      setPolls(res.polls);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to load polls.');
    } finally {
      setPollsLoading(false);
    }
  }, [statusFilter, categoryFilter, searchQuery, sortBy]);

  const loadPollDetail = useCallback(async (pollId: string) => {
    setDetailLoading(true);
    try {
      const res = await api.getPoll(pollId);
      setSelectedPoll(res.poll);
      setApiError(null);
    } catch (err) {
      setSelectedPoll(null);
      showToast('error', err instanceof Error ? err.message : 'Unable to load poll.');
    } finally {
      setDetailLoading(false);
    }
  }, [showToast]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await api.getAudit(undefined, 100);
      setAuditLogs(res.logs);
      setApiError(null);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to load audit log.');
    } finally {
      setAuditLoading(false);
    }
  }, []);

  // Honor ?poll=<id> share links on initial boot
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedPollId = params.get('poll');
    loadDashboard();
    if (sharedPollId) {
      setSelectedPollId(sharedPollId);
      setDetailTab('vote');
      setView('detail');
      loadPollDetail(sharedPollId);
    }
  }, [loadDashboard, loadPollDetail]);

  useEffect(() => {
    if (view === 'polls' || view === 'reports') {
      loadPolls();
    } else if (view === 'audit') {
      loadAudit();
    } else if (view === 'overview') {
      loadDashboard();
    }
  }, [view, loadPolls, loadAudit, loadDashboard]);

  // Update URL query cleanly when viewing a specific poll
  const syncUrlPoll = (pollId: string | null) => {
    const url = new URL(window.location.href);
    if (pollId) {
      url.searchParams.set('poll', pollId);
    } else {
      url.searchParams.delete('poll');
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  };

  const navigate = (next: AppView) => {
    setView(next);
    setMobileMenuOpen(false);
    if (next !== 'detail') {
      syncUrlPoll(null);
    }
  };

  const openPoll = (pollId: string, tab: 'vote' | 'results' = 'vote') => {
    setSelectedPollId(pollId);
    setDetailTab(tab);
    setView('detail');
    setMobileMenuOpen(false);
    syncUrlPoll(pollId);
    loadPollDetail(pollId);
  };

  const handleCreatePoll = async (payload: PollFormPayload) => {
    const res = await api.createPoll(payload);
    showToast('success', 'Poll published and saved.');
    setSelectedPoll(res.poll);
    setSelectedPollId(res.poll.id);
    setDetailTab(res.poll.status === 'active' ? 'vote' : 'results');
    setView('detail');
    syncUrlPoll(res.poll.id);
    loadDashboard();
  };

  const handleUpdatePoll = async (payload: PollFormPayload) => {
    if (!editingPoll) return;
    const res = await api.updatePoll(editingPoll.id, payload);
    showToast('success', 'Poll updated.');
    setSelectedPoll(res.poll);
    setSelectedPollId(res.poll.id);
    setEditingPoll(null);
    setView('detail');
    syncUrlPoll(res.poll.id);
    loadDashboard();
  };

  const handleVote = async (pollId: string, payload: VotePayload) => {
    const res = await api.submitVote(pollId, payload);
    setSelectedPoll(res.poll);
    showToast('success', res.updated ? 'Ballot updated.' : 'Ballot recorded.');
    loadDashboard();
  };

  const handleStatusChange = async (pollId: string, status: PollStatus) => {
    try {
      const res = await api.updatePoll(pollId, { status });
      if (selectedPollId === pollId) {
        setSelectedPoll(res.poll);
      }
      setPolls((prev) => prev.map((p) => (p.id === pollId ? { ...p, status: res.poll.status } : p)));
      showToast('success', `Poll marked as ${status}.`);
      loadDashboard();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to change status.');
    }
  };

  const handleDuplicate = async (pollId: string) => {
    try {
      const res = await api.duplicatePoll(pollId);
      showToast('success', 'Created draft copy.');
      openPoll(res.poll.id, 'results');
      loadDashboard();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to duplicate poll.');
    }
  };

  const handleDelete = async (pollId: string) => {
    try {
      await api.deletePoll(pollId);
      showToast('success', 'Poll deleted.');
      setSelectedPoll(null);
      setSelectedPollId(null);
      syncUrlPoll(null);
      setView('polls');
      loadPolls();
      loadDashboard();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to delete poll.');
    }
  };

  const handleCopyShareLink = async (pollId: string) => {
    const url = `${window.location.origin}${window.location.pathname}?poll=${encodeURIComponent(pollId)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('success', 'Shareable ballot link copied.');
    } catch {
      showToast('error', 'Could not copy link automatically.');
    }
  };

  const handleResetDemo = async () => {
    try {
      await api.resetDemo();
      showToast('success', 'Restored 6 sample polls.');
      loadDashboard();
      loadAudit();
      loadPolls();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to restore sample data.');
    }
  };

  const breadcrumbLabel = (() => {
    switch (view) {
      case 'overview':
        return 'Overview';
      case 'polls':
        return 'Polls';
      case 'create':
        return 'Polls / New Poll';
      case 'edit':
        return `Polls / Edit`;
      case 'detail':
        return selectedPoll ? `Polls / ${selectedPoll.title}` : 'Polls / Ballot';
      case 'reports':
        return 'Reports & Exports';
      case 'audit':
        return 'Audit Log';
    }
  })();

  const activeNavId: AppView =
    view === 'create' || view === 'edit' || view === 'detail' ? 'polls' : view;

  return (
    <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-[var(--color-border-hairline)]">
        <div className="h-16 px-6 flex items-center border-b border-[var(--color-border-hairline)]">
          <button
            onClick={() => navigate('overview')}
            className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0"
          >
            PollDesk
          </button>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNavId === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--color-accent-tint)] text-[var(--color-accent)]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="px-6 py-4 border-t border-[var(--color-border-hairline)] text-xs text-slate-500">
          <p className="font-medium text-slate-700">Python SQLite Store</p>
          <p className="mt-0.5">Ballots persist locally across restarts.</p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full border-r border-[var(--color-border-hairline)] flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[var(--color-border-hairline)]">
              <span className="text-lg font-bold tracking-tight text-slate-900 font-display">
                PollDesk
              </span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNavId === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium ${
                      active
                        ? 'bg-[var(--color-accent-tint)] text-[var(--color-accent)]'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-[var(--color-border-hairline)] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-slate-700 truncate">
              {breadcrumbLabel}
            </span>
          </div>

          <button
            onClick={() => {
              setEditingPoll(null);
              navigate('create');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Poll
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8 max-w-[1320px] w-full mx-auto">
          {apiError && (
            <div
              role="alert"
              className="mb-6 px-4 py-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-4"
            >
              <span>{apiError}</span>
              <button
                onClick={() => {
                  setApiError(null);
                  loadDashboard();
                  if (view === 'polls' || view === 'reports') loadPolls();
                }}
                className="text-xs font-semibold underline whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {view === 'overview' && (
            <OverviewView
              data={dashboard}
              loading={dashboardLoading}
              onOpenPoll={openPoll}
              onNavigatePolls={(st) => {
                setStatusFilter(st ?? 'all');
                navigate('polls');
              }}
              onNavigateCreate={() => {
                setEditingPoll(null);
                navigate('create');
              }}
              onNavigateAudit={() => navigate('audit')}
            />
          )}

          {view === 'polls' && (
            <PollsView
              polls={polls}
              loading={pollsLoading}
              statusFilter={statusFilter}
              categoryFilter={categoryFilter}
              searchQuery={searchQuery}
              sortBy={sortBy}
              onStatusChange={setStatusFilter}
              onCategoryChange={setCategoryFilter}
              onSearchChange={setSearchQuery}
              onSortChange={setSortBy}
              onOpenPoll={openPoll}
              onCreatePoll={() => {
                setEditingPoll(null);
                navigate('create');
              }}
              onDuplicatePoll={handleDuplicate}
              onCopyShareLink={handleCopyShareLink}
            />
          )}

          {view === 'create' && (
            <PollFormView
              mode="create"
              onCancel={() => navigate('polls')}
              onSubmit={handleCreatePoll}
            />
          )}

          {view === 'edit' && editingPoll && (
            <PollFormView
              mode="edit"
              initialPoll={editingPoll}
              onCancel={() => openPoll(editingPoll.id, 'results')}
              onSubmit={handleUpdatePoll}
            />
          )}

          {view === 'detail' && (
            <PollDetailView
              poll={selectedPoll}
              loading={detailLoading}
              initialTab={detailTab}
              onBack={() => navigate('polls')}
              onRefresh={async () => {
                if (selectedPollId) await loadPollDetail(selectedPollId);
              }}
              onVote={handleVote}
              onStatusChange={handleStatusChange}
              onEdit={(poll) => {
                setEditingPoll(poll);
                setView('edit');
              }}
              onDuplicate={handleDuplicate}
              onDelete={handleDelete}
              onCopyShareLink={handleCopyShareLink}
            />
          )}

          {view === 'reports' && (
            <ReportsView
              polls={polls}
              loading={pollsLoading}
              onOpenPoll={openPoll}
              onStatusChange={handleStatusChange}
            />
          )}

          {view === 'audit' && (
            <AuditView
              logs={auditLogs}
              loading={auditLoading}
              onOpenPoll={(pollId) => openPoll(pollId, 'results')}
              onResetDemo={handleResetDemo}
            />
          )}
        </main>
      </div>

      {/* Transient Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-md border text-sm font-medium shadow-md flex items-center gap-3 ${
            toast.kind === 'error'
              ? 'bg-red-50 text-red-900 border-red-200'
              : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          <span>{toast.message}</span>
          <button
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
