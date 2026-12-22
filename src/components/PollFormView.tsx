import { useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  POLL_CATEGORIES,
  type Poll,
  type PollFormPayload,
  type PollStatus,
  type PollType,
} from '../types';
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '../lib/format';

interface PollFormViewProps {
  mode: 'create' | 'edit';
  initialPoll?: Poll | null;
  onCancel: () => void;
  onSubmit: (payload: PollFormPayload) => Promise<void>;
}

interface DraftOption {
  key: string;
  id?: string;
  label: string;
  description: string;
}

export function PollFormView({ mode, initialPoll, onCancel, onSubmit }: PollFormViewProps) {
  const [title, setTitle] = useState(initialPoll?.title ?? '');
  const [description, setDescription] = useState(initialPoll?.description ?? '');
  const [category, setCategory] = useState(initialPoll?.category ?? 'Product');
  const [pollType, setPollType] = useState<PollType>(initialPoll?.pollType ?? 'single');
  const [status, setStatus] = useState<PollStatus>(initialPoll?.status ?? 'active');
  const [createdBy, setCreatedBy] = useState(initialPoll?.createdBy ?? 'Workspace Admin');
  const [startsAt, setStartsAt] = useState(() =>
    initialPoll?.startsAt
      ? toDatetimeLocalValue(initialPoll.startsAt)
      : toDatetimeLocalValue(new Date().toISOString()),
  );
  const [closesAt, setClosesAt] = useState(() =>
    initialPoll?.closesAt ? toDatetimeLocalValue(initialPoll.closesAt) : '',
  );
  const [allowAnonymous, setAllowAnonymous] = useState(initialPoll?.allowAnonymous ?? true);
  const [requireIdentifier, setRequireIdentifier] = useState(initialPoll?.requireIdentifier ?? false);
  const [showResultsBeforeVote, setShowResultsBeforeVote] = useState(
    initialPoll?.showResultsBeforeVote ?? true,
  );
  const [allowVoteChange, setAllowVoteChange] = useState(initialPoll?.allowVoteChange ?? true);
  const [maxSelections, setMaxSelections] = useState(initialPoll?.maxSelections ?? 2);

  const [options, setOptions] = useState<DraftOption[]>(() => {
    if (initialPoll && initialPoll.options.length > 0) {
      return initialPoll.options.map((opt, idx) => ({
        key: opt.id || `opt-${idx}`,
        id: opt.id,
        label: opt.label,
        description: opt.description,
      }));
    }
    return [
      { key: 'init-1', label: '', description: '' },
      { key: 'init-2', label: '', description: '' },
      { key: 'init-3', label: '', description: '' },
    ];
  });

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addOption = () => {
    if (options.length >= 12) return;
    setOptions((prev) => [
      ...prev,
      { key: `opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label: '', description: '' },
    ]);
  };

  const removeOption = (index: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== index));
  };

  const moveOption = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= options.length) return;
    setOptions((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy;
    });
  };

  const updateOption = (index: number, field: 'label' | 'description', value: string) => {
    setOptions((prev) =>
      prev.map((opt, idx) => (idx === index ? { ...opt, [field]: value } : opt)),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      setError('Please enter a poll title of at least 3 characters.');
      return;
    }

    const validOptions = options
      .map((o) => ({ id: o.id, label: o.label.trim(), description: o.description.trim() }))
      .filter((o) => o.label.length > 0);

    if (pollType !== 'rating' && validOptions.length < 2) {
      setError('Choice polls require at least 2 non-empty options.');
      return;
    }

    const startIso = fromDatetimeLocalValue(startsAt) ?? new Date().toISOString();
    const closeIso = closesAt ? fromDatetimeLocalValue(closesAt) : null;
    if (closeIso && new Date(closeIso).getTime() <= new Date(startIso).getTime()) {
      setError('Closing date must be after the start date.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        title: cleanTitle,
        description: description.trim(),
        category,
        pollType,
        status,
        allowAnonymous,
        requireIdentifier,
        showResultsBeforeVote,
        allowVoteChange,
        maxSelections:
          pollType === 'multiple'
            ? Math.max(2, Math.min(maxSelections, validOptions.length))
            : 1,
        startsAt: startIso,
        closesAt: closeIso,
        createdBy: createdBy.trim() || 'Workspace Admin',
        options: pollType === 'rating' ? [] : validOptions,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save poll.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {mode === 'create' ? 'Create New Poll' : 'Edit Poll Configuration'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Define your question, ballot type, answer choices, and privacy rules.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md"
        >
          {error}
        </div>
      )}

      {/* Core Details */}
      <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">Ballot Details</h2>

        <div className="space-y-1.5">
          <label htmlFor="poll-title" className="block text-sm font-medium text-slate-700">
            Question / Title
          </label>
          <input
            id="poll-title"
            type="text"
            required
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Which onboarding workshop slot fits your team best?"
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 placeholder:text-slate-400 focus:border-[var(--color-accent)]"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="poll-desc" className="block text-sm font-medium text-slate-700">
            Context & Instructions <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <textarea
            id="poll-desc"
            rows={3}
            maxLength={1200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Explain how results will be used and any guidance for voters."
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 placeholder:text-slate-400 focus:border-[var(--color-accent)]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="poll-category" className="block text-sm font-medium text-slate-700">
              Category
            </label>
            <select
              id="poll-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900"
            >
              {POLL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="poll-type" className="block text-sm font-medium text-slate-700">
              Ballot Type
            </label>
            <select
              id="poll-type"
              value={pollType}
              disabled={mode === 'edit'}
              onChange={(e) => setPollType(e.target.value as PollType)}
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
            >
              <option value="single">Single Choice</option>
              <option value="multiple">Multiple Choice</option>
              <option value="rating">Rating Scale (1–5)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="poll-status" className="block text-sm font-medium text-slate-700">
              Status
            </label>
            <select
              id="poll-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as PollStatus)}
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900"
            >
              <option value="active">Active (Open now)</option>
              <option value="scheduled">Scheduled</option>
              <option value="draft">Draft</option>
              <option value="closed">Closed</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="poll-author" className="block text-sm font-medium text-slate-700">
              Organizer
            </label>
            <input
              id="poll-author"
              type="text"
              maxLength={80}
              value={createdBy}
              onChange={(e) => setCreatedBy(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900"
            />
          </div>
        </div>
      </section>

      {/* Options Editor */}
      {pollType !== 'rating' ? (
        <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Answer Choices</h2>
              <p className="text-xs text-slate-500 mt-0.5">Add between 2 and 12 options. Reorder using arrows.</p>
            </div>
            {pollType === 'multiple' && (
              <div className="flex items-center gap-2 text-sm">
                <label htmlFor="max-sel" className="text-slate-600 whitespace-nowrap">
                  Max choices per voter:
                </label>
                <input
                  id="max-sel"
                  type="number"
                  min={2}
                  max={Math.max(2, options.length)}
                  value={maxSelections}
                  onChange={(e) => setMaxSelections(Number(e.target.value) || 2)}
                  className="w-16 px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900"
                />
              </div>
            )}
          </div>

          <div className="space-y-3">
            {options.map((opt, idx) => (
              <div
                key={opt.key}
                className="flex items-start gap-2.5 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0"
              >
                <span className="mt-2.5 w-6 text-xs font-mono tabular-nums text-slate-400 shrink-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    maxLength={120}
                    value={opt.label}
                    onChange={(e) => updateOption(idx, 'label', e.target.value)}
                    placeholder={`Option ${idx + 1} label`}
                    aria-label={`Option ${idx + 1} label`}
                    className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900 placeholder:text-slate-400 focus:border-[var(--color-accent)]"
                  />
                  <input
                    type="text"
                    maxLength={200}
                    value={opt.description}
                    onChange={(e) => updateOption(idx, 'description', e.target.value)}
                    placeholder="Short note (optional)"
                    aria-label={`Option ${idx + 1} description`}
                    className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-700 placeholder:text-slate-400 focus:border-[var(--color-accent)]"
                  />
                </div>
                <div className="flex items-center gap-1 shrink-0 pt-1">
                  <button
                    type="button"
                    onClick={() => moveOption(idx, -1)}
                    disabled={idx === 0}
                    aria-label="Move option up"
                    className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded hover:bg-slate-100"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveOption(idx, 1)}
                    disabled={idx === options.length - 1}
                    aria-label="Move option down"
                    className="p-1.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 rounded hover:bg-slate-100"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeOption(idx)}
                    disabled={options.length <= 2}
                    aria-label="Remove option"
                    className="p-1.5 text-slate-500 hover:text-red-700 disabled:opacity-30 rounded hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addOption}
            disabled={options.length >= 12}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 disabled:opacity-40 rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Option
          </button>
        </section>
      ) : (
        <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6">
          <h2 className="text-base font-semibold text-slate-900">1–5 Rating Scale</h2>
          <p className="mt-1 text-sm text-slate-600">
            Voters choose a numeric score from 1 (lowest) to 5 (highest). Results display the weighted average and score distribution.
          </p>
        </section>
      )}

      {/* Schedule & Rules */}
      <section className="bg-white border border-[var(--color-border-hairline)] rounded-lg p-6 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">Schedule & Ballot Rules</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="poll-start" className="block text-sm font-medium text-slate-700">
              Start Time
            </label>
            <input
              id="poll-start"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="poll-close" className="block text-sm font-medium text-slate-700">
              Closing Deadline <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="poll-close"
              type="datetime-local"
              value={closesAt}
              onChange={(e) => setClosesAt(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-border-hairline)] rounded-md text-slate-900"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-100 pt-2">
          <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
            <div>
              <span className="block text-sm font-medium text-slate-800">Anonymous voting</span>
              <span className="block text-xs text-slate-500">
                Hide voter names and emails from results logs and CSV exports.
              </span>
            </div>
            <input
              type="checkbox"
              checked={allowAnonymous}
              onChange={(e) => setAllowAnonymous(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
            />
          </label>

          <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
            <div>
              <span className="block text-sm font-medium text-slate-800">Require voter name or email</span>
              <span className="block text-xs text-slate-500">
                Prompt participants to identify themselves before submitting a ballot.
              </span>
            </div>
            <input
              type="checkbox"
              checked={requireIdentifier}
              onChange={(e) => setRequireIdentifier(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
            />
          </label>

          <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
            <div>
              <span className="block text-sm font-medium text-slate-800">Show live results before voting</span>
              <span className="block text-xs text-slate-500">
                Turn off to keep tallies hidden until a voter submits their own ballot.
              </span>
            </div>
            <input
              type="checkbox"
              checked={showResultsBeforeVote}
              onChange={(e) => setShowResultsBeforeVote(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
            />
          </label>

          <label className="flex items-start justify-between gap-4 py-3 cursor-pointer">
            <div>
              <span className="block text-sm font-medium text-slate-800">Allow voters to change ballot</span>
              <span className="block text-xs text-slate-500">
                Let participants update their previous submission while the poll remains active.
              </span>
            </div>
            <input
              type="checkbox"
              checked={allowVoteChange}
              onChange={(e) => setAllowVoteChange(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
            />
          </label>
        </div>
      </section>

      <div className="flex items-center justify-end gap-3 pb-6">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-[var(--color-border-hairline)] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2 text-sm font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          {submitting ? 'Saving...' : mode === 'create' ? 'Publish Poll' : 'Save Changes'}
        </button>
      </div>
    </form>
  );
}
