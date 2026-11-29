import type { TransactionType } from './enums';

export type CategoryDefinition = {
  slug: string;
  name: string;
  kind: TransactionType;
  /** lucide-react icon name */
  icon: string;
  color: string;
  /** Lower-case keywords matched against merchant names / narrations by the rule categoriser. */
  keywords: string[];
};

/**
 * Default catalogue seeded for every new user. Colours are a restrained set that sits well with
 * the yellow/charcoal brand in both themes (used only for chart series and category chips).
 */
export const DEFAULT_CATEGORIES: CategoryDefinition[] = [
  // Expenses
  { slug: 'food-dining', name: 'Food & Dining', kind: 'expense', icon: 'UtensilsCrossed', color: '#F59E0B', keywords: ['swiggy', 'zomato', 'restaurant', 'cafe', 'dominos', 'mcdonald', 'kfc', 'starbucks', 'eatsure', 'pizza'] },
  { slug: 'groceries', name: 'Groceries', kind: 'expense', icon: 'ShoppingBasket', color: '#84CC16', keywords: ['bigbasket', 'blinkit', 'zepto', 'dmart', 'jiomart', 'grofers', 'instamart', 'reliance fresh', 'more retail', 'kirana'] },
  { slug: 'transport', name: 'Transport', kind: 'expense', icon: 'Car', color: '#3B82F6', keywords: ['uber', 'ola', 'rapido', 'irctc', 'metro', 'redbus', 'fastag', 'petrol', 'fuel', 'hpcl', 'bpcl', 'indian oil', 'iocl'] },
  { slug: 'shopping', name: 'Shopping', kind: 'expense', icon: 'ShoppingBag', color: '#A855F7', keywords: ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'croma', 'reliance digital', 'tata cliq'] },
  { slug: 'bills-utilities', name: 'Bills & Utilities', kind: 'expense', icon: 'Receipt', color: '#EF4444', keywords: ['electricity', 'bescom', 'tneb', 'msedcl', 'airtel', 'jio', 'vodafone', 'vi ', 'bsnl', 'broadband', 'act fibernet', 'gas', 'water bill', 'dth', 'tata play'] },
  { slug: 'rent-housing', name: 'Rent & Housing', kind: 'expense', icon: 'Home', color: '#0EA5E9', keywords: ['rent', 'nobroker', 'maintenance', 'society'] },
  { slug: 'entertainment', name: 'Entertainment', kind: 'expense', icon: 'Clapperboard', color: '#EC4899', keywords: ['netflix', 'hotstar', 'prime video', 'spotify', 'bookmyshow', 'pvr', 'inox', 'youtube premium', 'sonyliv', 'zee5'] },
  { slug: 'health', name: 'Health', kind: 'expense', icon: 'HeartPulse', color: '#14B8A6', keywords: ['pharmacy', 'apollo', 'medplus', '1mg', 'pharmeasy', 'netmeds', 'hospital', 'clinic', 'diagnostic', 'practo'] },
  { slug: 'education', name: 'Education', kind: 'expense', icon: 'GraduationCap', color: '#6366F1', keywords: ['school', 'college', 'tuition', 'udemy', 'coursera', 'byju', 'unacademy', 'fees'] },
  { slug: 'travel', name: 'Travel', kind: 'expense', icon: 'Plane', color: '#06B6D4', keywords: ['makemytrip', 'goibibo', 'indigo', 'air india', 'vistara', 'akasa', 'oyo', 'airbnb', 'cleartrip', 'yatra', 'booking.com'] },
  { slug: 'personal-care', name: 'Personal Care', kind: 'expense', icon: 'Sparkles', color: '#F472B6', keywords: ['salon', 'urban company', 'spa', 'barber'] },
  { slug: 'insurance', name: 'Insurance', kind: 'expense', icon: 'ShieldCheck', color: '#64748B', keywords: ['insurance', 'lic', 'policybazaar', 'hdfc life', 'icici pru', 'star health'] },
  { slug: 'investments', name: 'Investments', kind: 'expense', icon: 'TrendingUp', color: '#22C55E', keywords: ['zerodha', 'groww', 'upstox', 'mutual fund', 'sip', 'kuvera', 'coin', 'nps', 'ppf'] },
  { slug: 'emi-loans', name: 'EMI & Loans', kind: 'expense', icon: 'Landmark', color: '#F97316', keywords: ['emi', 'loan', 'bajaj finserv', 'home credit', 'credit card payment'] },
  { slug: 'gifts-donations', name: 'Gifts & Donations', kind: 'expense', icon: 'Gift', color: '#E11D48', keywords: ['donation', 'charity', 'temple', 'gift'] },
  { slug: 'other-expense', name: 'Other', kind: 'expense', icon: 'CircleEllipsis', color: '#737373', keywords: [] },
  // Income
  { slug: 'salary', name: 'Salary', kind: 'income', icon: 'BriefcaseBusiness', color: '#16A34A', keywords: ['salary', 'payroll', 'sal cr'] },
  { slug: 'business', name: 'Business', kind: 'income', icon: 'Store', color: '#0D9488', keywords: ['invoice', 'client payment'] },
  { slug: 'freelance', name: 'Freelance', kind: 'income', icon: 'Laptop', color: '#2563EB', keywords: ['freelance', 'upwork', 'fiverr'] },
  { slug: 'interest-dividends', name: 'Interest & Dividends', kind: 'income', icon: 'PiggyBank', color: '#CA8A04', keywords: ['interest', 'int.pd', 'dividend', 'int cr'] },
  { slug: 'refunds', name: 'Refunds & Cashback', kind: 'income', icon: 'RotateCcw', color: '#7C3AED', keywords: ['refund', 'cashback', 'reversal'] },
  { slug: 'other-income', name: 'Other Income', kind: 'income', icon: 'CircleEllipsis', color: '#737373', keywords: [] },
];

export const FALLBACK_CATEGORY_SLUG: Record<TransactionType, string> = {
  expense: 'other-expense',
  income: 'other-income',
};
