import type { PaymentMethod } from '@expense-tracker/shared';

export type ParsedNarration = {
  /** Best guess at who the money went to / came from. */
  merchantName?: string;
  method: PaymentMethod;
};

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/i;
const NOISE = new Set(['UPI', 'DR', 'CR', 'IMPS', 'NEFT', 'RTGS', 'PAYMENT', 'PAY', 'P2A', 'P2P', 'P2M', 'TRANSFER', 'TO', 'FROM', 'BY', 'REF', 'MOB', 'MOBILE', 'BANKING', 'INB', 'IB', 'NA', 'NIL']);

/** Known brands: collapse many narration spellings into one clean merchant name. */
const ALIASES: [RegExp, string][] = [
  [/swiggy/i, 'Swiggy'], [/zomato/i, 'Zomato'], [/blinkit|grofers/i, 'Blinkit'], [/zepto/i, 'Zepto'],
  [/bigbasket|bb ?daily/i, 'BigBasket'], [/d-?mart|avenue supermarts/i, 'DMart'], [/amazon|amzn/i, 'Amazon'],
  [/flipkart/i, 'Flipkart'], [/myntra/i, 'Myntra'], [/uber/i, 'Uber'], [/\bola\b|olacabs|ani technologies/i, 'Ola'],
  [/rapido/i, 'Rapido'], [/irctc/i, 'IRCTC'], [/netflix/i, 'Netflix'], [/spotify/i, 'Spotify'], [/hotstar|disney/i, 'Disney+ Hotstar'],
  [/bookmyshow/i, 'BookMyShow'], [/makemytrip/i, 'MakeMyTrip'], [/airtel/i, 'Airtel'], [/\bjio\b|reliance jio/i, 'Jio'],
  [/bescom/i, 'BESCOM'], [/phonepe/i, 'PhonePe'], [/google ?pay|gpay/i, 'Google Pay'], [/paytm/i, 'Paytm'],
  [/zerodha/i, 'Zerodha'], [/groww/i, 'Groww'], [/apollo/i, 'Apollo'], [/starbucks/i, 'Starbucks'],
];

function titleCase(s: string) {
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(Llp|Ltd|Pvt|Inc)\b/g, (m) => m.toUpperCase().replace('LTD', 'Ltd').replace('PVT', 'Pvt').replace('INC', 'Inc'));
}

export function cleanMerchantName(raw: string): string | undefined {
  let s = raw
    .replace(/@[a-z0-9.\-]+/gi, ' ') // UPI handles
    .replace(/[0-9]{5,}/g, ' ') // reference numbers
    .replace(/[^\p{L}\p{N}&'.\- ]+/gu, ' ') // keep letters in any script (é, हिन्दी…)
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length < 2) return undefined;
  for (const [rx, name] of ALIASES) if (rx.test(s)) return name;
  s = s.slice(0, 60);
  return s === s.toUpperCase() || s === s.toLowerCase() ? titleCase(s) : s;
}

function tokensOf(narration: string) {
  return narration.split(/[/*\-]/).map((t) => t.trim()).filter(Boolean);
}

function firstNameToken(tokens: string[]): string | undefined {
  for (const t of tokens) {
    const u = t.toUpperCase();
    if (NOISE.has(u)) continue;
    if (/^\d+$/.test(t) || IFSC.test(t) || t.includes('@')) continue;
    if (/^[A-Z0-9]{10,}$/.test(u) && /\d/.test(u)) continue; // reference codes like HDFCN52024112345
    if (t.length < 2) continue;
    return t;
  }
  return undefined;
}

/**
 * Understands the narration conventions of Indian bank statements:
 *  UPI/DR/412345678901/SWIGGY/YESB/swiggy@ybl/Order        (SBI-style)
 *  UPI-SWIGGY-swiggy@ybl-YESB0YBLUPI-412345678901-Order    (HDFC-style)
 *  NEFT-HDFCN52024112345-ACME CORP-SALARY, IMPS-412…-NAME-…, POS 4012XXXXXXXX1234 AMAZON, ATM WDL …
 */
export function parseNarration(narrationIn: string): ParsedNarration {
  const narration = narrationIn.replace(/\s+/g, ' ').trim();
  const up = narration.toUpperCase();

  if (/^(UPI|.{0,20}-UPI)[/\-\s]/.test(up) || up.startsWith('UPI')) {
    const idx = up.indexOf('UPI');
    const name = firstNameToken(tokensOf(narration.slice(idx)));
    return { method: 'upi', ...(name ? withName(name) : {}) };
  }
  if (/^(IMPS|NEFT|RTGS)\b/.test(up) || /^(MB|IB|INB)[\s/\-](IMPS|NEFT|RTGS)/.test(up)) {
    // Drop the channel prefix ("MB IMPS", "NEFT CR", "RTGS DR") so the first remaining token is the party.
    const stripped = narration.replace(/^[A-Z]{2,3}[\s/\-](?=(IMPS|NEFT|RTGS))/i, '').replace(/^(IMPS|NEFT|RTGS)(\s+(CR|DR))?[\s*/\-]*/i, '');
    const name = firstNameToken(tokensOf(stripped));
    return { method: 'bank_transfer', ...(name ? withName(name) : {}) };
  }
  if (/\b(ATM|NWD|CASH WDL|CASH WITHDRAWAL|CSH WDL)\b/.test(up)) return { method: 'cash', merchantName: 'ATM withdrawal' };
  if (/^(CHQ|CHEQUE|CLG|CTS)\b/.test(up)) return { method: 'cheque' };
  if (/^(POS|ECOM|ECM|PUR|PURCHASE|VISA|MASTERCARD|RUPAY)\b/.test(up)) {
    const rest = narration
      .replace(/^(POS|ECOM|ECM|PUR|PURCHASE|VISA|MASTERCARD|RUPAY)\b\s*/i, '')
      .replace(/\b\d{4}[X*]{4,}\d{4}\b/gi, ' ')
      .replace(/\b\d{6,}\b/g, ' ');
    const name = cleanMerchantName(rest);
    return { method: 'card', ...(name ? { merchantName: name } : {}) };
  }
  if (/\b(INT\.?\s?PD|INTEREST|INT\.? CREDIT)\b/.test(up)) return { method: 'bank_transfer', merchantName: 'Bank interest' };

  const name = cleanMerchantName(narration);
  return { method: 'other', ...(name ? { merchantName: name } : {}) };
}

function withName(token: string): { merchantName?: string } {
  const n = cleanMerchantName(token);
  return n ? { merchantName: n } : {};
}
