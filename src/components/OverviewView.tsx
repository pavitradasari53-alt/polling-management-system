import { ArrowRight, Download, Plus } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardData, Poll } from '../types';
import {
  formatDateShort,
  formatPollType,
  formatRelativeTime,
  formatStatusLabel,
  statusTextClass,
} from '../lib/format';
import { api } from '../lib/api';

interface OverviewViewProps {
  data: DashboardData | null;
  loading: boolean;
  onOpenPoll: (pollId: string, initialTab?: 'vote' | 'results') => void;
  onNavigatePolls: (statusFilter?: string) => void;
  onNavigateCreate: () => void;
  onNavigateAudit: () => void;
}

export function OverviewView({
  data,
  loading,
  onOpenPoll,
  onNavigatePolls,
  onNavigateCreate,
  onNavigateAudit,
}: OverviewViewProps) {
  if (loading && !data) {
    return (
      <div className="space-y-8 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--color-border-hairline)] bg-white rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[var(--color-border-hairline)]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="p-6 space-y-2">
              <div className="h-3.5 w-24 bg-slate-100 rounded" />
              <div className="h-8 w-16 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-72 bg-white border border-[var(--color-border-hairline)] rounded-lg" />
          <div className="h-72 bg-white border border-[var(--color-border-hairline)] rounded-lg" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-12 text-center">
        <h2 className="text-lg font-semibold text-slate-900">No polling data available</h2>
        <p className="mt-1 text-sm text-slate-600">Create your first poll to start collecting responses.</p>
        <button
          onClick={onNavigateCreate}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Create Poll
        </button>
      </div>
    );
  }

  const { kpis, velocity, categories, recentPolls, recentActivity } = data;
  const maxCategoryVotes = Math.max(1, ...categories.map((c) => c.votes));

  return (
    <div className="space-y-8">
      {/* Intro & Single Focal Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Workspace Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track live ballot volume, manage active deadlines, and review recent polling activity.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <a
            href={api.summaryExportUrl()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Export Summary
          </a>
        </div>
      </div>

      {/* Unified KPI Strip (Single-Elevation, Zero Nested Cards) */}
      <section
        aria-label="Key polling metrics"
        className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[var(--color-border-hairline)] rounded-lg divide-y md:divide-y-0 md:divide-x divide-[var(--color-border-hairline)] overflow-hidden"
      >
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Active Polls</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {kpis.activePolls}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {kpis.closingSoon > 0
              ? `${kpis.closingSoon} closing within 72h`
              : `${kpis.scheduledPolls} scheduled`}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Total Ballots Cast</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {kpis.totalVotes.toLocaleString()}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Across {kpis.totalPolls} total polls
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Avg. Ballots / Poll</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {kpis.avgVotesPerPoll.toFixed(1)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Recorded in SQLite</p>
        </div>
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Closed Polls</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {kpis.closedPolls}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Final tallies archived
          </p>
        </div>
      </section>

      {/* Main Analytics Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <section className="lg:col-span-2 bg-white border border-[var(--color-border-hairline)] rounded-lg p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Ballot Activity (Last 7 Days)</h2>
              <p className="text-xs text-slate-500 mt-0.5">Daily submissions across all active and closed polls</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
              {velocity.reduce((acc, p) => acc + p.votes, 0)} votes
            </span>
          </div>
          <div className="flex-1 min-h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={velocity} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e7ec" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#667085', fontSize: 12 }}
                  axisLine={{ stroke: '#e4e7ec' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#667085', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f2f4f7' }}
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #e4e7ec',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: '#101828',
                    boxShadow: '0 2px 8px rgba(16,24,40,0.06)',
                  }}
                  formatter={(value: unknown) => [`${value} ballots`, 'Submissions']}
                />
                <Bar dataKey="votes" fill="#1d4ed8" radius={[3, 3, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6 flex flex-col">
          <h2 className="text-base font-semibold text-slate-900">Votes by Category</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-6">Participation volume grouped by department</p>

          {categories.length === 0 ? (
            <p className="text-sm text-slate-500 my-auto text-center">No votes recorded yet.</p>
          ) : (
            <ul className="space-y-4 my-auto">
              {categories.map((cat) => {
                const widthPct = Math.max(4, Math.round((cat.votes / maxCategoryVotes) * 100));
                return (
                  <li key={cat.category}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium text-slate-800 truncate">{cat.category}</span>
                      <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
                        {cat.votes} votes · {cat.polls} {cat.polls === 1 ? 'poll' : 'polls'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-[var(--color-accent)] rounded-sm transition-all duration-300"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Bottom Split: Recent Polls Table + Recent Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 bg-white border border-[var(--color-border-hairline)] rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--color-border-hairline)] flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Recent Polls</h2>
            <button
              onClick={() => onNavigatePolls('all')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-accent)] hover:text-[var(--color-accent-hover)] whitespace-nowrap shrink-0"
            >
              View all polls
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--color-border-hairline)] text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-6">Poll Title</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Ballots</th>
                  <th className="py-3 px-6 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-hairline)]">
                {recentPolls.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-sm text-slate-500">
                      No polls yet. Click New Poll to get started.
                    </td>
                  </tr>
                ) : (
                  recentPolls.map((poll: Poll) => (
                    <tr key={poll.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-6">
                        <button
                          onClick={() => onOpenPoll(poll.id, poll.status === 'active' ? 'vote' : 'results')}
                          className="text-sm font-medium text-slate-900 hover:text-[var(--color-accent)] text-left"
                        >
                          {poll.title}
                        </button>
                        <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                          <span>{poll.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatPollType(poll.pollType)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateShort(poll.closesAt)}</span>
                        </div>
                      </td>
                      <td className={`py-3.5 px-4 text-xs font-medium whitespace-nowrap ${statusTextClass(poll.status)}`}>
                        {formatStatusLabel(poll.status)}
                      </td>
                      <td className="py-3.5 px-4 text-right text-sm font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {poll.totalVotes}
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <button
                          onClick={() => onOpenPoll(poll.id, poll.status === 'active' ? 'vote' : 'results')}
                          className="text-xs font-medium text-[var(--color-accent)] hover:text-[var(--color-accent-hover)] whitespace-nowrap shrink-0"
                        >
                          {poll.status === 'active' ? 'Open Ballot' : 'View Results'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--color-border-hairline)] flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
            <button
              onClick={onNavigateAudit}
              className="text-xs font-medium text-[var(--color-accent)] hover:text-[var(--color-accent-hover)] whitespace-nowrap shrink-0"
            >
              Full log
            </button>
          </div>
          <ul className="divide-y divide-[var(--color-border-hairline)]">
            {recentActivity.length === 0 ? (
              <li className="px-6 py-8 text-center text-sm text-slate-500">No activity recorded yet.</li>
            ) : (
              recentActivity.slice(0, 6).map((item) => (
                <li key={item.id} className="px-6 py-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 truncate">{item.action}</span>
                    <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 truncate">
                    {item.pollTitle ? `${item.pollTitle} · ` : ''}
                    {item.actor}
                  </p>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>
    </div>
  );
}
