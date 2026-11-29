/** Single source of truth for product identity. Rename the product here. */
export const BRAND = {
  name: 'Expense Tracker',
  tagline: 'Spend smarter. Save better.',
  colors: {
    primary: '#FACC15', // yellow
    charcoal: '#171717',
    white: '#FFFFFF',
    softGrey: '#E5E7EB',
    secondaryText: '#737373',
  },
} as const;

export const DEFAULT_CURRENCY = 'INR';
export const DEFAULT_LOCALE = 'en-IN';
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
