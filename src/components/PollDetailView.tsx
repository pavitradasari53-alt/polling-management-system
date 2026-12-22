import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Edit3,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Poll, PollStatus, VotePayload } from '../types';
import {
  formatDateShort,
  formatDateTime,
  formatPollType,
  formatStatusLabel,
  statusTextClass,
} from '../lib/format';
import { api } from '../lib/api';

interface PollDetailViewProps {
  poll: Poll | null;
  loading: boolean;
  initialTab: 'vote' | 'results';
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onVote: (pollId: string, payload: VotePayload) => Promise<void>;
  onStatusChange: (pollId: string, status: PollStatus) => Promise<void>;
  onEdit: (poll: Poll) => void;
  onDuplicate: (pollId: string) => void;
  onDelete: (pollId: string) => Promise<void>;
  onCopyShareLink: (pollId: string) => void;
}

const CHART_COLORS = ['#1d4ed8', '#334155', '#475569', '#64748b', '#94a3b8', '#0f766e'];

export function PollDetailView({
  poll,
  loading,
  initialTab,
  onBack,
  onRefresh,
  onVote,
  onStatusChange,
  onEdit,
  onDuplicate,
  onDelete,
  onCopyShareLink,
}: PollDetailViewProps) {
  const [tab, setTab] = useState<'vote' | 'results' | 'ballots'>(initialTab);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [ratingValue, setRatingValue] = useState<number | null>(null);
  const [voterName, setVoterName] = useState('');
  const [voterEmail, setVoterEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, poll?.id]);

  useEffect(() => {
    if (poll) {
      setSelectedIds(poll.userSelection || []);
      setRatingValue(poll.userRating ?? null);
      setError('');
      setConfirmDelete(false);
    }
  }, [poll?.id, poll?.hasVoted]);

  useEffect(() => {
    if (!autoRefresh || !poll) return;
    const id = window.setInterval(() => {
      onRefresh();
    }, 5000);
    return () => window.clearInterval(id);
  }, [autoRefresh, poll?.id, onRefresh]);

  if (loading && !poll) {
    return (
      <div className="max-w-4xl space-y-6 animate-pulse">
        <div className="h-6 w-48 bg-slate-100 rounded" />
        <div className="h-80 bg-white border border-[var(--color-border-hairline)] rounded-lg" />
      </div>
    );
  }

  if (!poll) {
    return (
      <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-12 text-center">
        <h2 className="text-lg font-semibold text-slate-900">Poll not found</h2>
        <p className="mt-1 text-sm text-slate-600">It may have been removed or the link is outdated.</p>
        <button
          onClick={onBack}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[var(--color-accent)] rounded-md"
        >
          Back to Polls
        </button>
      </div>
    );
  }

  const canVote = poll.status === 'active' && (!poll.hasVoted || poll.allowVoteChange);
  const canSeeResults = poll.showResultsBeforeVote || poll.hasVoted || poll.status !== 'active';

  const toggleOption = (optId: string) => {
    if (!canVote) return;
    if (poll.pollType === 'single') {
      setSelectedIds([optId]);
      return;
    }
    setSelectedIds((prev) => {
      if (prev.includes(optId)) {
        return prev.filter((id) => id !== optId);
      }
      if (prev.length >= poll.maxSelections) {
        setError(`You can select up to ${poll.maxSelections} choices for this poll.`);
        return prev;
      }
      setError('');
      return [...prev, optId];
    });
  };

  const handleVoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (poll.requireIdentifier && !voterName.trim() && !voterEmail.trim()) {
      setError('Please enter your name or email address to record this ballot.');
      return;
    }

    if (poll.pollType === 'rating') {
      if (ratingValue === null || ratingValue < 1 || ratingValue > 5) {
        setError('Please choose a rating between 1 and 5.');
        return;
      }
    } else if (selectedIds.length === 0) {
      setError('Please select at least one option before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      await onVote(poll.id, {
        optionIds: poll.pollType === 'rating' ? undefined : selectedIds,
        ratingValue: poll.pollType === 'rating' ? (ratingValue ?? undefined) : undefined,
        voterName: voterName.trim() || undefined,
        voterEmail: voterEmail.trim() || undefined,
      });
      setTab('results');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit ballot.');
    } finally {
      setSubmitting(false);
    }
  };

  const chartData =
    poll.pollType === 'rating' && poll.ratingSummary
      ? poll.ratingSummary.buckets.map((b) => ({ name: b.label, votes: b.votes, percentage: b.percentage }))
      : poll.options.map((o) => ({
          name: o.label.length > 26 ? `${o.label.slice(0, 26)}…` : o.label,
          fullName: o.label,
          votes: o.votes,
          percentage: o.percentage,
        }));

  const maxOptionVotes = Math.max(
    1,
    ...(poll.pollType === 'rating' && poll.ratingSummary
      ? poll.ratingSummary.buckets.map((b) => b.votes)
      : poll.options.map((o) => o.votes)),
  );

  return (
    <div className="max-w-5xl space-y-6">
      {/* Header & Controls */}
      <div className="space-y-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Polls
        </button>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0">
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
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">
                {poll.totalVotes} {poll.totalVotes === 1 ? 'ballot' : 'ballots'}
              </span>
            </div>

            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
              {poll.title}
            </h1>
            {poll.description && (
              <p className="mt-2 text-sm text-slate-600 max-w-3xl leading-relaxed">
                {poll.description}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              onClick={() => onCopyShareLink(poll.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              Share Link
            </button>
            <a
              href={api.pollExportUrl(poll.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </a>
            <button
              onClick={() => onEdit(poll)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit
            </button>
            <button
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete poll"
              className="p-2 text-slate-500 hover:text-red-700 bg-white border border-[var(--color-border-hairline)] hover:bg-red-50 rounded-md"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Inline Delete Confirmation */}
      {confirmDelete && (
        <div
          role="alertdialog"
          aria-labelledby="delete-confirm-title"
          className="bg-red-50 border border-red-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <p id="delete-confirm-title" className="text-sm font-semibold text-red-900">
              Delete this poll and all {poll.totalVotes} recorded ballots?
            </p>
            <p className="text-xs text-red-700 mt-0.5">This action permanently removes the poll from SQLite.</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              onClick={() => onDelete(poll.id)}
              className="px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap"
            >
              Confirm Delete
            </button>
          </div>
        </div>
      )}

      {/* Workspace Tabs & Quick Admin Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--color-border-hairline)] pb-3">
        <div role="tablist" aria-label="Poll view tabs" className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          <button
            role="tab"
            aria-selected={tab === 'vote'}
            onClick={() => setTab('vote')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              tab === 'vote' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Ballot
          </button>
          <button
            role="tab"
            aria-selected={tab === 'results'}
            onClick={() => setTab('results')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              tab === 'results' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Live Results
          </button>
          <button
            role="tab"
            aria-selected={tab === 'ballots'}
            onClick={() => setTab('ballots')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              tab === 'ballots' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Ballot Log ({poll.totalVotes})
          </button>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--color-accent)]"
            />
            Auto-refresh (5s)
          </label>
          <button
            onClick={() => onRefresh()}
            title="Refresh tallies"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-[var(--color-border-hairline)] rounded-md whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {poll.status === 'active' ? (
            <button
              onClick={() => onStatusChange(poll.id, 'closed')}
              className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md whitespace-nowrap shrink-0"
            >
              Close Poll
            </button>
          ) : (
            <button
              onClick={() => onStatusChange(poll.id, 'active')}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md whitespace-nowrap shrink-0"
            >
              Reopen Poll
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: BALLOT */}
      {tab === 'vote' && (
        <form onSubmit={handleVoteSubmit} className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {poll.pollType === 'multiple'
                  ? `Select up to ${poll.maxSelections} choices`
                  : poll.pollType === 'rating'
                    ? 'Choose a rating from 1 to 5'
                    : 'Select one option'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {poll.allowAnonymous ? 'Ballot is anonymous in public reports.' : 'Organizer records voter identifier.'}
                {poll.allowVoteChange ? ' You may update your selection while active.' : ' Final once submitted.'}
              </p>
            </div>
            {poll.hasVoted && (
              <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">
                Your ballot is recorded
              </span>
            )}
          </div>

          {poll.status !== 'active' && (
            <div className="px-4 py-3 text-sm text-slate-700 bg-slate-50 border border-[var(--color-border-hairline)] rounded-md">
              This poll is currently <strong>{formatStatusLabel(poll.status)}</strong> and is not accepting votes.
            </div>
          )}

          {poll.hasVoted && !poll.allowVoteChange && poll.status === 'active' && (
            <div className="px-4 py-3 text-sm text-slate-700 bg-slate-50 border border-[var(--color-border-hairline)] rounded-md">
              You have already submitted a ballot for this poll. Vote editing is disabled by the organizer.
            </div>
          )}

          {error && (
            <div role="alert" className="px-4 py-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
              {error}
            </div>
          )}

          {poll.pollType === 'rating' ? (
            <div className="grid grid-cols-5 gap-3 max-w-lg">
              {[1, 2, 3, 4, 5].map((num) => {
                const active = ratingValue === num;
                return (
                  <button
                    key={num}
                    type="button"
                    disabled={!canVote}
                    onClick={() => setRatingValue(num)}
                    className={`h-16 rounded-lg border text-lg font-semibold font-mono tabular-nums transition-colors ${
                      active
                        ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                        : 'bg-white border-[var(--color-border-hairline)] text-slate-900 hover:border-slate-400'
                    } disabled:opacity-60`}
                  >
                    {num}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {poll.options.map((opt) => {
                const selected = selectedIds.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!canVote}
                    onClick={() => toggleOption(opt.id)}
                    className={`w-full text-left px-4 py-3.5 rounded-lg border flex items-start gap-3.5 transition-colors ${
                      selected
                        ? 'bg-[var(--color-accent-tint)] border-[var(--color-accent)]'
                        : 'bg-white border-[var(--color-border-hairline)] hover:border-slate-300'
                    } disabled:opacity-70`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 w-4.5 h-4.5 shrink-0 flex items-center justify-center border ${
                        poll.pollType === 'single' ? 'rounded-full' : 'rounded'
                      } ${
                        selected
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-900">{opt.label}</span>
                      {opt.description && (
                        <span className="block mt-0.5 text-xs text-slate-500">{opt.description}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Optional or Required Voter Identity */}
          {canVote && (
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="voter-name" className="block text-xs font-medium text-slate-600">
                  Your Name {poll.requireIdentifier ? '(required)' : '(optional)'}
                </label>
                <input
                  id="voter-name"
                  type="text"
                  maxLength={80}
                  value={voterName}
                  onChange={(e) => setVoterName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 placeholder:text-slate-400"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="voter-email" className="block text-xs font-medium text-slate-600">
                  Email Address {poll.requireIdentifier ? '(required)' : '(optional)'}
                </label>
                <input
                  id="voter-email"
                  type="email"
                  maxLength={120}
                  value={voterEmail}
                  onChange={(e) => setVoterEmail(e.target.value)}
                  placeholder="alex@company.org"
                  className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 placeholder:text-slate-400"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => onDuplicate(poll.id)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Duplicate poll as draft
            </button>

            <div className="flex items-center gap-3">
              {canSeeResults && (
                <button
                  type="button"
                  onClick={() => setTab('results')}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                >
                  View Results
                </button>
              )}
              {canVote && (
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-60 rounded-md whitespace-nowrap shrink-0"
                >
                  {submitting ? 'Submitting...' : poll.hasVoted ? 'Update Ballot' : 'Submit Ballot'}
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: RESULTS & CHARTS */}
      {tab === 'results' && (
        <div className="space-y-6">
          {!canSeeResults ? (
            <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-12 text-center">
              <h2 className="text-base font-semibold text-slate-900">Results are hidden until you vote</h2>
              <p className="mt-1 text-sm text-slate-600">
                Submit your ballot first to unlock live tallies and breakdown charts.
              </p>
              <button
                onClick={() => setTab('vote')}
                className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[var(--color-accent)] rounded-md"
              >
                Go to Ballot
              </button>
            </div>
          ) : (
            <>
              {/* Proportional Bars Summary */}
              <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">Tally Breakdown</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {poll.pollType === 'multiple'
                        ? 'Percentage represents share of voters selecting each option.'
                        : poll.pollType === 'rating'
                          ? `Weighted average score across ${poll.totalVotes} ratings.`
                          : 'Share of total ballots cast per choice.'}
                    </p>
                  </div>
                  {poll.pollType === 'rating' && poll.ratingSummary && (
                    <div className="text-right">
                      <span className="text-3xl font-semibold font-mono tabular-nums text-slate-900">
                        {poll.ratingSummary.average.toFixed(2)}
                      </span>
                      <span className="ml-1 text-xs text-slate-500">/ 5.00 avg</span>
                    </div>
                  )}
                </div>

                {poll.pollType === 'rating' && poll.ratingSummary ? (
                  <ul className="space-y-4">
                    {[...poll.ratingSummary.buckets].reverse().map((bucket) => {
                      const isPeak = bucket.votes > 0 && bucket.votes === maxOptionVotes;
                      return (
                        <li key={bucket.score}>
                          <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="font-medium text-slate-900 font-mono tabular-nums">
                              {bucket.label}
                              {poll.userRating === bucket.score && (
                                <span className="ml-2 text-xs font-sans text-[var(--color-accent)]">Your vote</span>
                              )}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-600">
                              {bucket.votes} votes · {bucket.percentage.toFixed(1)}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-3 w-full bg-slate-100 rounded-sm overflow-hidden">
                            <div
                              className={`h-full rounded-sm transition-all duration-300 ${
                                isPeak ? 'bg-[var(--color-accent)]' : 'bg-slate-400'
                              }`}
                              style={{ width: `${Math.max(bucket.votes > 0 ? 2 : 0, bucket.percentage)}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <ul className="space-y-4">
                    {poll.options.map((opt) => {
                      const isPeak = opt.votes > 0 && opt.votes === maxOptionVotes;
                      const isUserChoice = poll.userSelection.includes(opt.id);
                      return (
                        <li key={opt.id}>
                          <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="font-medium text-slate-900">
                              {opt.label}
                              {isUserChoice && (
                                <span className="ml-2 text-xs text-[var(--color-accent)] font-medium">
                                  Your choice
                                </span>
                              )}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap shrink-0">
                              {opt.votes} · {opt.percentage.toFixed(1)}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-3 w-full bg-slate-100 rounded-sm overflow-hidden">
                            <div
                              className={`h-full rounded-sm transition-all duration-300 ${
                                isPeak ? 'bg-[var(--color-accent)]' : 'bg-slate-400'
                              }`}
                              style={{ width: `${Math.max(opt.votes > 0 ? 2 : 0, opt.percentage)}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Charts Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6">
                  <h3 className="text-sm font-semibold text-slate-900 mb-4">Vote Distribution Chart</h3>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e7ec" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fill: '#667085', fontSize: 12 }} />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={120}
                          tick={{ fill: '#344054', fontSize: 11 }}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: '#f2f4f7' }}
                          contentStyle={{
                            backgroundColor: '#ffffff',
                            border: '1px solid #e4e7ec',
                            borderRadius: '6px',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="votes" radius={[0, 3, 3, 0]} maxBarSize={28}>
                          {chartData.map((entry, index) => (
                            <Cell
                              key={`cell-${entry.name}`}
                              fill={index === 0 ? CHART_COLORS[0] : CHART_COLORS[index % CHART_COLORS.length]}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6">
                  <h3 className="text-sm font-semibold text-slate-900 mb-4">7-Day Response Velocity</h3>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={poll.trend || []} margin={{ top: 4, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e7ec" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: '#667085', fontSize: 12 }} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fill: '#667085', fontSize: 12 }} tickLine={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#ffffff',
                            border: '1px solid #e4e7ec',
                            borderRadius: '6px',
                            fontSize: '12px',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="votes"
                          stroke="#1d4ed8"
                          strokeWidth={2}
                          fill="#eff4ff"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: BALLOT LOG */}
      {tab === 'ballots' && (
        <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--color-border-hairline)] flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent Ballots</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Showing up to 25 latest submissions ({poll.allowAnonymous ? 'anonymized' : 'identified'}).
              </p>
            </div>
            <a
              href={api.pollExportUrl(poll.id)}
              className="text-xs font-medium text-[var(--color-accent)] hover:text-[var(--color-accent-hover)] whitespace-nowrap"
            >
              Download full CSV
            </a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border-hairline)] text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-6">Voter</th>
                  <th className="py-3 px-4">Selection</th>
                  <th className="py-3 px-6 text-right whitespace-nowrap">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-hairline)]">
                {!poll.recentBallots || poll.recentBallots.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-sm text-slate-500">
                      No ballots recorded yet.
                    </td>
                  </tr>
                ) : (
                  poll.recentBallots.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-6">
                        <div className="text-sm font-medium text-slate-900">{b.voter}</div>
                        {b.email && <div className="text-xs text-slate-500">{b.email}</div>}
                      </td>
                      <td className="py-3 px-4 text-sm text-slate-700">
                        {b.ratingValue !== null
                          ? `${b.ratingValue} / 5`
                          : b.choices.join(', ') || '—'}
                      </td>
                      <td className="py-3 px-6 text-right text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateTime(b.submittedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
