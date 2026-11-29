import { useColorScheme } from 'react-native';

const light = {
  background: '#F5F6F8',
  card: '#FFFFFF',
  text: '#14171C',
  muted: '#6B7380',
  border: '#E3E6EA',
  primary: '#2F6FEB',
  danger: '#D94A4A',
};

const dark: typeof light = {
  background: '#0E1014',
  card: '#1A1D23',
  text: '#F1F3F5',
  muted: '#9AA3AF',
  border: '#2A2F37',
  primary: '#5B8EF5',
  danger: '#EF6B6B',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
