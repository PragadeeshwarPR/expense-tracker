import { ArrowLeftRight, BarChart3, FileUp, LayoutDashboard, type LucideIcon, PiggyBank, Settings, Sparkles, Target } from 'lucide-react';

export type NavItem = { path: string; label: string; icon: LucideIcon };

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { path: '/import', label: 'Import', icon: FileUp },
  { path: '/budgets', label: 'Budgets', icon: Target },
  { path: '/analytics', label: 'Analytics', icon: BarChart3 },
  { path: '/goals', label: 'Savings goals', icon: PiggyBank },
  { path: '/assistant', label: 'Assistant', icon: Sparkles },
  { path: '/settings', label: 'Settings', icon: Settings },
];
