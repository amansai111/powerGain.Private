import { THEME_OPTIONS, type ThemeId } from '../utils/theme';

interface ThemeSwitcherProps {
  theme: ThemeId;
  onChange: (next: ThemeId) => void;
  compact?: boolean;
}

export function ThemeSwitcher({ theme, onChange, compact = false }: ThemeSwitcherProps) {
  return (
    <div className={compact ? 'flex items-center gap-1.5 flex-wrap' : 'space-y-1.5'}>
      {!compact && (
        <div className="text-[11px] font-medium text-[var(--pg-muted)]">
          Theme Color
        </div>
      )}
      <div
        className={
          compact
            ? 'flex items-center gap-1.5 flex-wrap'
            : 'grid grid-cols-2 gap-1.5'
        }
        role="group"
        aria-label="Select color theme"
      >
        {THEME_OPTIONS.map((opt) => {
          const active = theme === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              aria-pressed={active}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[var(--pg-accent)] bg-[var(--pg-accent-soft)] text-[var(--pg-text)] font-semibold'
                  : 'border-[var(--pg-border)] bg-[var(--pg-surface)] text-[var(--pg-text-2)] hover:bg-[var(--pg-hover)]'
              }`}
            >
              <span
                className="w-3 h-3 rounded-full border border-black/20 shrink-0 flex items-center justify-center"
                style={{ backgroundColor: opt.bgPreview }}
                aria-hidden="true"
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: opt.accentPreview }}
                />
              </span>
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
