import { Copy, Download, Plus, Search } from 'lucide-react';
import { POLL_CATEGORIES, type Poll } from '../types';
import {
  formatDateShort,
  formatPollType,
  formatStatusLabel,
  statusTextClass,
} from '../lib/format';
import { api } from '../lib/api';

interface PollsViewProps {
  polls: Poll[];
  loading: boolean;
  statusFilter: string;
  categoryFilter: string;
  searchQuery: string;
  sortBy: string;
  onStatusChange: (status: string) => void;
  onCategoryChange: (cat: string) => void;
  onSearchChange: (q: string) => void;
  onSortChange: (sort: string) => void;
  onOpenPoll: (pollId: string, tab?: 'vote' | 'results') => void;
  onCreatePoll: () => void;
  onDuplicatePoll: (pollId: string) => void;
  onCopyShareLink: (pollId: string) => void;
}

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'closed', label: 'Closed' },
  { id: 'draft', label: 'Draft' },
];

export function PollsView({
  polls,
  loading,
  statusFilter,
  categoryFilter,
  searchQuery,
  sortBy,
  onStatusChange,
  onCategoryChange,
  onSearchChange,
  onSortChange,
  onOpenPoll,
  onCreatePoll,
  onDuplicatePoll,
  onCopyShareLink,
}: PollsViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Polls Directory</h1>
          <p className="mt-1 text-sm text-slate-600">
            Browse active ballots, filter by department or schedule, and inspect live results.
          </p>
        </div>
        <button
          onClick={onCreatePoll}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          New Poll
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter polls by status"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                onClick={() => onStatusChange(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search title or topic..."
              aria-label="Search polls"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 placeholder:text-slate-400 focus:border-[var(--color-accent)]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => onCategoryChange(e.target.value)}
            aria-label="Filter by category"
            className="px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-700"
          >
            <option value="all">All categories</option>
            {POLL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            aria-label="Sort polls"
            className="px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-700"
          >
            <option value="newest">Newest first</option>
            <option value="votes">Most votes</option>
            <option value="closing">Closing soon</option>
          </select>
        </div>
      </div>

      {/* Polls List */}
      {loading ? (
        <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg divide-y divide-[var(--color-border-hairline)] animate-pulse">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="p-6 space-y-2.5">
              <div className="h-4 w-64 bg-slate-100 rounded" />
              <div className="h-3.5 w-96 max-w-full bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : polls.length === 0 ? (
        <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-12 text-center">
          <h2 className="text-base font-semibold text-slate-900">No matching polls found</h2>
          <p className="mt-1 text-sm text-slate-600">
            Adjust your filters or search query, or create a new poll.
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              onClick={() => {
                onStatusChange('all');
                onCategoryChange('all');
                onSearchChange('');
              }}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              Reset Filters
            </button>
            <button
              onClick={onCreatePoll}
              className="px-4 py-2 text-sm font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] rounded-md whitespace-nowrap shrink-0"
            >
              Create Poll
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg divide-y divide-[var(--color-border-hairline)]">
          {polls.map((poll) => {
            const topOption =
              poll.pollType === 'rating' && poll.ratingSummary
                ? poll.totalVotes > 0
                  ? `${poll.ratingSummary.average.toFixed(2)} / 5 average`
                  : 'No ratings yet'
                : poll.leadingOption
                  ? `Leading: ${poll.leadingOption}`
                  : 'Awaiting first ballot';

            return (
              <article
                key={poll.id}
                className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5 hover:bg-slate-50/60 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs flex-wrap">
                    <span className={`font-semibold ${statusTextClass(poll.status)}`}>
                      {formatStatusLabel(poll.status)}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-600">{poll.category}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-600">{formatPollType(poll.pollType)}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-500">Closes {formatDateShort(poll.closesAt)}</span>
                    {poll.hasVoted && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="font-medium text-[var(--color-accent)]">Voted</span>
                      </>
                    )}
                  </div>

                  <h2 className="mt-1.5 text-lg font-semibold text-slate-900">
                    <button
                      onClick={() => onOpenPoll(poll.id, poll.status === 'active' && !poll.hasVoted ? 'vote' : 'results')}
                      className="text-left hover:text-[var(--color-accent)] transition-colors"
                    >
                      {poll.title}
                    </button>
                  </h2>

                  {poll.description && (
                    <p className="mt-1 text-sm text-slate-600 line-clamp-2 max-w-3xl">
                      {poll.description}
                    </p>
                  )}

                  <div className="mt-3 flex items-center gap-4 text-xs text-slate-500 flex-wrap">
                    <span className="font-mono tabular-nums font-medium text-slate-800">
                      {poll.totalVotes} {poll.totalVotes === 1 ? 'ballot' : 'ballots'}
                    </span>
                    <span className="truncate max-w-md">{topOption}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {poll.status === 'active' && (
                    <button
                      onClick={() => onOpenPoll(poll.id, 'vote')}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      {poll.hasVoted ? 'Edit Ballot' : 'Vote Now'}
                    </button>
                  )}
                  <button
                    onClick={() => onOpenPoll(poll.id, 'results')}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Results
                  </button>
                  <button
                    onClick={() => onCopyShareLink(poll.id)}
                    title="Copy shareable ballot link"
                    aria-label={`Copy share link for ${poll.title}`}
                    className="p-2 text-slate-500 hover:text-slate-900 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onDuplicatePoll(poll.id)}
                    title="Duplicate poll as draft"
                    aria-label={`Duplicate ${poll.title}`}
                    className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Duplicate
                  </button>
                  <a
                    href={api.pollExportUrl(poll.id)}
                    title="Export CSV report"
                    aria-label={`Export CSV for ${poll.title}`}
                    className="p-2 text-slate-500 hover:text-slate-900 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
