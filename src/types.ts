export type PollType = 'single' | 'multiple' | 'rating';
export type PollStatus = 'active' | 'scheduled' | 'closed' | 'draft';

export const POLL_CATEGORIES = [
  'Product',
  'Engineering',
  'Operations',
  'Community',
  'Policy',
  'Events',
] as const;

export type PollCategory = (typeof POLL_CATEGORIES)[number];

export interface PollOption {
  id: string;
  label: string;
  description: string;
  sortOrder: number;
  votes: number;
  percentage: number;
}

export interface RatingBucket {
  score: number;
  label: string;
  votes: number;
  percentage: number;
}

export interface RatingSummary {
  average: number;
  buckets: RatingBucket[];
}

export interface TrendPoint {
  date: string;
  label: string;
  votes: number;
}

export interface BallotRecord {
  id: string;
  voter: string;
  email: string;
  choices: string[];
  ratingValue: number | null;
  submittedAt: string;
}

export interface Poll {
  id: string;
  title: string;
  description: string;
  category: string;
  pollType: PollType;
  status: PollStatus;
  allowAnonymous: boolean;
  requireIdentifier: boolean;
  showResultsBeforeVote: boolean;
  allowVoteChange: boolean;
  maxSelections: number;
  startsAt: string | null;
  closesAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  totalVotes: number;
  totalSelections: number;
  options: PollOption[];
  ratingSummary: RatingSummary | null;
  leadingOption: string | null;
  hasVoted: boolean;
  userSelection: string[];
  userRating: number | null;
  trend?: TrendPoint[];
  recentBallots?: BallotRecord[];
}

export interface DashboardKpis {
  totalPolls: number;
  activePolls: number;
  scheduledPolls: number;
  closedPolls: number;
  closingSoon: number;
  totalVotes: number;
  avgVotesPerPoll: number;
}

export interface CategoryBreakdown {
  category: string;
  votes: number;
  polls: number;
}

export interface AuditEntry {
  id: string;
  pollId: string | null;
  pollTitle: string | null;
  action: string;
  actor: string;
  details: string;
  createdAt: string;
}

export interface DashboardData {
  kpis: DashboardKpis;
  velocity: TrendPoint[];
  categories: CategoryBreakdown[];
  recentPolls: Poll[];
  recentActivity: AuditEntry[];
}

export interface PollFormPayload {
  title: string;
  description: string;
  category: string;
  pollType: PollType;
  status: PollStatus;
  allowAnonymous: boolean;
  requireIdentifier: boolean;
  showResultsBeforeVote: boolean;
  allowVoteChange: boolean;
  maxSelections: number;
  startsAt: string;
  closesAt: string | null;
  createdBy: string;
  options: Array<{ id?: string; label: string; description: string }>;
}

export interface VotePayload {
  optionIds?: string[];
  ratingValue?: number;
  voterName?: string;
  voterEmail?: string;
}

export type AppView = 'overview' | 'polls' | 'create' | 'edit' | 'detail' | 'reports' | 'audit';
