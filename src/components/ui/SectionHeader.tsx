import type { ReactNode } from 'react';

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  meta?: ReactNode;
  action?: ReactNode;
  as?: 'h2' | 'h3';
}

export function SectionHeader({ title, subtitle, meta, action, as = 'h2' }: SectionHeaderProps) {
  const Heading = as;
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-baseline gap-3 flex-wrap">
          <Heading className="text-xl sm:text-2xl font-bold tracking-tight text-[#F5F5F5]">
            {title}
          </Heading>
          {meta && <span className="font-mono text-xs text-[#8C8C8C] tabular-nums">{meta}</span>}
        </div>
        {subtitle && (
          <p className="text-xs sm:text-sm text-[#9E9E9E] mt-1 max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
