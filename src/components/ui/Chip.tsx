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
      ? 'border-[#F5F5F5] bg-[#F5F5F5] text-[#090909]'
      : 'border-[#333333] text-[#B3B3B3] hover:border-[#F5F5F5] hover:text-[#F5F5F5]'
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
