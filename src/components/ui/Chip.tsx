interface ChipProps {
  label: string;
  active?: boolean;
  onClick?: () => void;
  badge?: boolean;
  title?: string;
}

/**
 * Monochrome pill used for filters, subgenres, and tags.
 * Renders as a static badge when no onClick is provided.
 */
export function Chip({ label, active = false, onClick, badge = false, title }: ChipProps) {
  const classes = `inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border transition-colors whitespace-nowrap ${
    active
      ? 'border-[#F4F0E7] bg-[#F4F0E7] text-[#0C0B0A]'
      : 'border-[#3B3733] text-[#B6AFA2] hover:border-[#F4F0E7] hover:text-[#F4F0E7]'
  } ${badge ? 'font-mono uppercase tracking-wider' : ''}`;

  if (!onClick) {
    return (
      <span className={classes} title={title}>
        {label}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      className={`${classes} cursor-pointer`}
    >
      {label}
    </button>
  );
}
