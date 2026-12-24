interface PanasonicLogoProps {
  className?: string;
  compact?: boolean;
}

/**
 * Crisp Panasonic blue (#0041C0) wordmark logo for top-left header/sidebar placement.
 */
export function PanasonicLogo({ className = '', compact = false }: PanasonicLogoProps) {
  return (
    <div className={`inline-flex items-center select-none ${className}`} aria-label="Panasonic">
      <svg
        viewBox="0 0 212 36"
        className={compact ? 'h-5 w-auto' : 'h-6 w-auto'}
        role="img"
        aria-label="Panasonic"
      >
        <text
          x="0"
          y="28"
          fill="#0041C0"
          fontFamily="'Plus Jakarta Sans', 'Inter', 'Helvetica Neue', Arial, sans-serif"
          fontWeight="900"
          fontSize="31"
          letterSpacing="-0.8"
        >
          Panasonic
        </text>
      </svg>
    </div>
  );
}
