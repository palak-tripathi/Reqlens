import { useId } from 'react';

interface ReqLensLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'emblem' | 'tile';
  animated?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<ReqLensLogoProps['size']>, number> = {
  xs: 24,
  sm: 32,
  md: 40,
  lg: 56,
  xl: 88,
};

export function ReqLensLogo({
  size = 'md',
  variant = 'emblem',
  animated = false,
  className = '',
}: ReqLensLogoProps) {
  const uid = useId().replace(/:/g, '');
  const px = SIZE_MAP[size];

  const svgContent = (
    <svg
      width={px}
      height={px}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={variant === 'emblem' ? className : undefined}
    >
      <defs>
        <linearGradient id={`rl-aperture-${uid}`} x1="8" y1="8" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0E7FF" />
          <stop offset="52%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
        <linearGradient id={`rl-glass-${uid}`} x1="12" y1="12" x2="46" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0E7FF" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#6366F1" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id={`rl-stem-${uid}`} x1="40" y1="40" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#E0E7FF" />
        </linearGradient>
      </defs>

      {/* Precision aperture outer arc */}
      <circle
        cx="28"
        cy="28"
        r="21"
        stroke={`url(#rl-aperture-${uid})`}
        strokeOpacity="0.34"
        strokeWidth="1.35"
        strokeDasharray="6 5"
      />

      {/* Primary optical lens frame */}
      <circle
        cx="28"
        cy="28"
        r="16.5"
        fill={`url(#rl-glass-${uid})`}
        stroke={`url(#rl-aperture-${uid})`}
        strokeWidth="2.8"
        className={animated ? 'rl-stroke-draw' : undefined}
      />

      {/* Geometric document sheet silhouette centered inside the lens */}
      <path
        d="M21.5 18.5H30.5L35 23V36.5C35 37.3 34.3 38 33.5 38H21.5C20.7 38 20 37.3 20 36.5V20C20 19.2 20.7 18.5 21.5 18.5Z"
        stroke="#F1F5F9"
        strokeOpacity="0.94"
        strokeWidth="1.9"
        strokeLinejoin="round"
        className={animated ? 'rl-stroke-draw' : undefined}
      />

      {/* Requirement traceability lines inside document */}
      <path
        d="M23.5 25.5H31.5"
        stroke="#38BDF8"
        strokeWidth="2"
        strokeLinecap="round"
        className={animated ? 'rl-stroke-draw' : undefined}
      />
      <path
        d="M23.5 30H29.5"
        stroke="#E0E7FF"
        strokeWidth="2"
        strokeLinecap="round"
        className={animated ? 'rl-stroke-draw' : undefined}
      />
      <path
        d="M23.5 34.2H27"
        stroke="#818CF8"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Traceability node anchor */}
      <circle cx="31.5" cy="34.2" r="2.1" fill="#38BDF8" />
      <circle cx="35" cy="23" r="1.6" fill="#6366F1" />

      {/* Optical lens precision handle */}
      <path
        d="M40.2 40.2L53.5 53.5"
        stroke={`url(#rl-stem-${uid})`}
        strokeWidth="4.8"
        strokeLinecap="round"
        className={animated ? 'rl-stroke-draw' : undefined}
      />
      <path
        d="M41.5 40.5L52.2 51.2"
        stroke="#F1F5F9"
        strokeOpacity="0.48"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );

  if (variant === 'tile') {
    return (
      <div
        className={`relative inline-flex items-center justify-center rounded-2xl bg-gradient-to-br from-[#1B2640] via-[#131B2E] to-[#090D16] p-2 border border-[#263452] shadow-[inset_0_1px_0_rgba(224,231,255,0.14),0_8px_20px_-8px_rgba(3,6,14,0.72)] ${
          animated ? 'transition-transform duration-300 hover:scale-[1.04]' : ''
        } ${className}`}
      >
        {svgContent}
      </div>
    );
  }

  return svgContent;
}
