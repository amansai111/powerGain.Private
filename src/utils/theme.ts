export type ThemeId = 'cream' | 'sky' | 'sage' | 'dark';

export interface ThemeOption {
  id: ThemeId;
  label: string;
  bgPreview: string;
  accentPreview: string;
}

export const STORE_INFO = {
  name: 'PowerGain Supplements Store',
  address: 'Bonda Gaon, Opposite Assam Roofing Limited, Narangi, Guwahati - 781026',
  creator: 'Aman Sai',
  contactNumber: '9365329917, 87248 18644, 88224 58647',
} as const;

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'cream',
    label: 'Light Cream',
    bgPreview: '#FAF6EE',
    accentPreview: '#F5B700',
  },
  {
    id: 'sky',
    label: 'Royal Blue',
    bgPreview: '#F3F6FB',
    accentPreview: '#2563EB',
  },
  {
    id: 'sage',
    label: 'Sage Green',
    bgPreview: '#F1F7F3',
    accentPreview: '#059669',
  },
  {
    id: 'dark',
    label: 'Black Gold',
    bgPreview: '#060608',
    accentPreview: '#F5B700',
  },
];

const THEME_STORAGE_KEY = 'pg_theme';

export function getSavedTheme(): ThemeId {
  if (typeof window === 'undefined') return 'cream';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'cream' || saved === 'sky' || saved === 'sage' || saved === 'dark') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'cream';
}

export function applyTheme(themeId: ThemeId): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', themeId);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    } catch {
      // ignore storage errors
    }
  }
}
