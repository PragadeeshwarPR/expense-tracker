import {
  ArrowLeftRight,
  BarChart3,
  FileUp,
  LayoutDashboard,
  type LucideIcon,
  PiggyBank,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react';

export type NavItem = {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Short description shown on the module page header. */
  summary: string;
  /** Delivery phase (docs/ARCHITECTURE.md §8) that brings this module to life. */
  phase: number;
  highlights: string[];
};

export const NAV_ITEMS: NavItem[] = [
  {
    path: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    summary: 'Your money at a glance.',
    phase: 2,
    highlights: ['Income, expenses, balance & savings', 'Monthly spending and income vs expenses charts', 'Category breakdown, recent transactions, budget & goal progress'],
  },
  {
    path: '/transactions',
    label: 'Transactions',
    icon: ArrowLeftRight,
    summary: 'Every rupee in and out.',
    phase: 5,
    highlights: ['Add, edit and delete income & expenses', 'Search with date, category and payment-method filters', 'Full transaction history'],
  },
  {
    path: '/import',
    label: 'Import',
    icon: FileUp,
    summary: 'Bring in bank statements instead of typing.',
    phase: 6,
    highlights: ['CSV and PDF bank statements', 'Automatic merchant detection & categorisation', 'Duplicate detection and a preview you approve before anything is saved'],
  },
  {
    path: '/budgets',
    label: 'Budgets',
    icon: Target,
    summary: 'Plan the month, stay on track.',
    phase: 7,
    highlights: ['Monthly and per-category limits', 'Remaining budget and progress', 'Overspending warnings'],
  },
  {
    path: '/analytics',
    label: 'Analytics',
    icon: BarChart3,
    summary: 'Trends that explain your spending.',
    phase: 7,
    highlights: ['Daily, weekly, monthly and yearly spend', 'Category comparisons', 'Income vs expenses and savings trends'],
  },
  {
    path: '/goals',
    label: 'Savings goals',
    icon: PiggyBank,
    summary: 'Save with purpose.',
    phase: 9,
    highlights: ['Targets and deadlines', 'Record contributions', 'Progress and completion percentage'],
  },
  {
    path: '/assistant',
    label: 'Assistant',
    icon: Sparkles,
    summary: 'Ask questions about your own money.',
    phase: 8,
    highlights: ['“How much did I spend on food this month?”', 'Answers grounded only in your transactions', 'Private to your account'],
  },
  {
    path: '/settings',
    label: 'Settings',
    icon: Settings,
    summary: 'Profile, preferences and security.',
    phase: 3,
    highlights: ['Profile & theme', 'Currency and notification preferences', 'Security and account deletion'],
  },
];
