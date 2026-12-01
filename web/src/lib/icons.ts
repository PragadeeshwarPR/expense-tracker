import {
  BriefcaseBusiness, Car, CircleEllipsis, Clapperboard, Gift, GraduationCap, HeartPulse, Home, Landmark, Laptop, Plane, PiggyBank,
  Receipt, RotateCcw, ShieldCheck, ShoppingBag, ShoppingBasket, Sparkles, Store, Tag, TrendingUp, UtensilsCrossed, Coffee, Bike,
  Smartphone, Wallet, Music, Dumbbell, PawPrint, Baby, Wrench, BookOpen, Gamepad2, Shirt, type LucideIcon,
} from 'lucide-react';

/** Curated set (keeps the bundle small — never import the whole icon pack). */
const ICONS: Record<string, LucideIcon> = {
  BriefcaseBusiness, Car, CircleEllipsis, Clapperboard, Gift, GraduationCap, HeartPulse, Home, Landmark, Laptop, Plane, PiggyBank,
  Receipt, RotateCcw, ShieldCheck, ShoppingBag, ShoppingBasket, Sparkles, Store, Tag, TrendingUp, UtensilsCrossed, Coffee, Bike,
  Smartphone, Wallet, Music, Dumbbell, PawPrint, Baby, Wrench, BookOpen, Gamepad2, Shirt,
};

export const ICON_NAMES = Object.keys(ICONS);
export const getIcon = (name?: string): LucideIcon => (name && ICONS[name]) || Tag;
