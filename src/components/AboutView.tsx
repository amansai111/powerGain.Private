import { MapPin, Phone, Store, UserCheck } from 'lucide-react';
import { STORE_INFO, type ThemeId } from '../utils/theme';
import { BrandLogoImage } from './BrandMark';
import { ThemeSwitcher } from './ThemeSwitcher';

interface AboutViewProps {
  theme: ThemeId;
  onThemeChange: (next: ThemeId) => void;
}

export function AboutView({ theme, onThemeChange }: AboutViewProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
          About Store &amp; Application
        </h1>
        <p className="text-xs text-[var(--pg-muted)] mt-0.5">
          Store address, developer details &amp; manual theme settings
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 p-6 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-5">
          <div className="flex items-center gap-4 pb-4 border-b border-[var(--pg-border)]">
            <BrandLogoImage className="w-20 h-20" />
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--pg-text)]">
                {STORE_INFO.name}
              </h2>
              <p className="text-xs text-[var(--pg-accent-text)] font-medium mt-0.5">
                Nutrition, Supplements &amp; Smart GST Billing
              </p>
            </div>
          </div>

          <div className="space-y-4 text-sm">
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-[var(--pg-accent-text)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-medium text-[var(--pg-muted)]">
                  Store Address
                </div>
                <div className="text-[var(--pg-text)] font-medium mt-0.5">
                  {STORE_INFO.address}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <UserCheck className="w-4 h-4 text-[var(--pg-accent-text)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-medium text-[var(--pg-muted)]">
                  Developer
                </div>
                <div className="text-[var(--pg-text)] font-semibold mt-0.5">
                  {STORE_INFO.creator}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Phone className="w-4 h-4 text-[var(--pg-accent-text)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-medium text-[var(--pg-muted)]">
                  Contact Number
                </div>
                <div className="font-mono text-[var(--pg-text)] font-semibold mt-0.5">
                  {STORE_INFO.contactNumber}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Store className="w-4 h-4 text-[var(--pg-accent-text)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-medium text-[var(--pg-muted)]">
                  Billing &amp; Inventory Mode
                </div>
                <div className="text-[var(--pg-text-2)] text-xs mt-0.5">
                  Manual entry &amp; Excel (.xlsx / .csv) bulk import enabled with real-time PostgreSQL persistence.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 p-6 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
              Appearance &amp; Theme Switcher
            </h2>
            <p className="text-xs text-[var(--pg-muted)] leading-relaxed">
              Switch between Light Cream (default) and 3 additional color themes anytime. Your selection is saved automatically.
            </p>
            <div className="pt-2">
              <ThemeSwitcher theme={theme} onChange={onThemeChange} />
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--pg-border)] text-xs text-[var(--pg-muted)]">
            {STORE_INFO.name} · {STORE_INFO.creator} · {STORE_INFO.contactNumber}
          </div>
        </div>
      </div>
    </div>
  );
}
