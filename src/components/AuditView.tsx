import { useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import type { AuditEntry } from '../types';
import { formatDateTime } from '../lib/format';

interface AuditViewProps {
  logs: AuditEntry[];
  loading: boolean;
  onOpenPoll: (pollId: string) => void;
  onResetDemo: () => Promise<void>;
}

export function AuditView({ logs, loading, onOpenPoll, onResetDemo }: AuditViewProps) {
  const [search, setSearch] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const filtered = logs.filter((entry) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.actor.toLowerCase().includes(q) ||
      entry.details.toLowerCase().includes(q) ||
      (entry.pollTitle ?? '').toLowerCase().includes(q)
    );
  });

  const handleReset = async () => {
    setResetting(true);
    try {
      await onResetDemo();
      setConfirmReset(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Audit Log</h1>
          <p className="mt-1 text-sm text-slate-600">
            Chronological record of poll creation, status updates, and ballot submissions stored in SQLite.
          </p>
        </div>

        <button
          onClick={() => setConfirmReset(true)}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore Sample Polls
        </button>
      </div>

      {confirmReset && (
        <div
          role="alertdialog"
          className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <p className="text-sm font-semibold text-amber-900">
              Replace current database records with the 6 sample polls?
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              Custom polls and ballots you created will be cleared.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setConfirmReset(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              disabled={resetting}
              onClick={handleReset}
              className="px-3 py-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-md"
            >
              {resetting ? 'Restoring...' : 'Restore Samples'}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-[var(--color-border-hairline)] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[var(--color-border-hairline)]">
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by action, poll, or actor..."
              aria-label="Filter audit logs"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 placeholder:text-slate-400"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--color-border-hairline)] text-xs font-medium text-slate-500 bg-slate-50/70">
                <th className="py-3 px-6 whitespace-nowrap">Action</th>
                <th className="py-3 px-4">Poll</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Details</th>
                <th className="py-3 px-6 text-right whitespace-nowrap">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border-hairline)]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                    Loading audit log...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                    No matching activity entries.
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-6 text-sm font-medium text-slate-900 whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-700">
                      {entry.pollId && entry.pollTitle ? (
                        <button
                          onClick={() => onOpenPoll(entry.pollId!)}
                          className="text-left hover:text-[var(--color-accent)]"
                        >
                          {entry.pollTitle}
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {entry.actor}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-md">
                      {entry.details}
                    </td>
                    <td className="py-3 px-6 text-right text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatDateTime(entry.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
