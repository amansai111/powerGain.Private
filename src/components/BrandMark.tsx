import { useState } from 'react';
import { Dumbbell, Package } from 'lucide-react';

export const LOGO_URL = '/assets/aistudio/power-gain-supplements-logo_56845032.jpg';

export const CATEGORY_DEFAULT_IMAGES: Record<string, string> = {
  'Whey Protein': '/src/assets/images/product_whey_protein_1796127775448.jpg',
  'Mass Gainer': '/src/assets/images/product_mass_gainer_1796127776883.jpg',
  Creatine: '/src/assets/images/product_creatine_1796127776833.jpg',
  'Pre-Workout': '/src/assets/images/product_pre_workout_1796127776846.jpg',
  BCAA: '/src/assets/images/product_pre_workout_1796127776846.jpg',
};

export function BrandLogoImage({ className = 'w-10 h-10' }: { className?: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${className} rounded-lg bg-black border border-[var(--pg-accent)]/50 flex items-center justify-center shrink-0`}
        aria-hidden="true"
      >
        <Dumbbell className="w-5 h-5 text-[var(--pg-accent)]" />
      </div>
    );
  }

  return (
    <img
      src={LOGO_URL}
      alt="PowerGain Supplements Store emblem"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} rounded-lg bg-black object-contain border border-[var(--pg-border-strong)] shrink-0`}
    />
  );
}

export function ProductThumbnail({
  src,
  category,
  alt,
  className = 'w-12 h-12',
}: {
  src?: string;
  category: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = src && src.trim() ? src : CATEGORY_DEFAULT_IMAGES[category] || '';

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`${className} rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] flex items-center justify-center shrink-0 text-[var(--pg-accent-text)]`}
        aria-hidden="true"
      >
        <Package className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} rounded-lg object-cover border border-[var(--pg-border)] bg-[var(--pg-surface-alt)] shrink-0`}
    />
  );
}
