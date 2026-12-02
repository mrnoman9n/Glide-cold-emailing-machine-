import React from 'react';

export const ui = {
  card: 'bg-white dark:bg-[#0B101E] border border-[#E5E8EA] dark:border-slate-800/80 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:shadow-none',
  subtleCard: 'bg-[#FAFAFB] dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800/80 rounded-lg',
  input:
    'w-full bg-white dark:bg-[#060913] border border-[#E5E8EA] dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-[#0F172A] dark:text-slate-100 placeholder:text-[#575353]/60 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#2671F9] focus:ring-2 focus:ring-[#2671F9]/15 transition-colors',
  btnPrimary:
    'px-3.5 py-2 text-xs font-medium bg-[#2671F9] hover:bg-[#1E5EDB] disabled:opacity-50 text-white rounded-lg inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0',
  btnSecondary:
    'px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#0F1629] hover:bg-[#F7F7F7] dark:hover:bg-slate-800 border border-[#E5E8EA] dark:border-slate-700/80 disabled:opacity-50 text-[#0F172A] dark:text-slate-200 rounded-lg inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0',
  tableHeader: 'border-b border-[#E5E8EA] dark:border-slate-800/80 text-[#575353] dark:text-slate-400',
  tableDivider: 'divide-y divide-[#E5E8EA] dark:divide-slate-800/60',
  rowHover: 'hover:bg-[#F7F7F7]/80 dark:hover:bg-slate-900/40 transition-colors',
  textPrimary: 'text-[#0F172A] dark:text-white',
  textSecondary: 'text-[#575353] dark:text-slate-400',
};

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-[#0F172A] dark:text-white tracking-tight font-display">
          {title}
        </h1>
        {description && (
          <p className="text-sm text-[#575353] dark:text-slate-400 mt-0.5 max-w-3xl">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  highlightTag,
  accentTone = 'blue',
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  highlightTag?: string;
  accentTone?: 'blue' | 'cyan' | 'indigo' | 'amber';
}) {
  const iconBg =
    accentTone === 'cyan'
      ? 'bg-[#3DC8E3]'
      : accentTone === 'indigo'
      ? 'bg-[#5554D4]'
      : accentTone === 'amber'
      ? 'bg-[#FEA00A]'
      : 'bg-[#2671F9]';

  return (
    <div className={`${ui.card} p-4 flex flex-col justify-between gap-3`}>
      <div className="flex items-start gap-3">
        <div className={`w-10 h-10 rounded-full ${iconBg} text-white flex items-center justify-center shrink-0`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-[#575353] dark:text-slate-400 truncate">{label}</div>
          <div className="mt-1 text-2xl font-bold text-[#0F172A] dark:text-white font-display tabular-nums tracking-tight">
            {value}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        {highlightTag ? (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E0F7EB] dark:bg-emerald-950/50 text-[#0F766E] dark:text-emerald-300 font-medium tabular-nums whitespace-nowrap">
            {highlightTag}
          </span>
        ) : (
          <span />
        )}
        <span className="text-[#575353] dark:text-slate-400 tabular-nums truncate">{sub}</span>
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="py-14 px-6 text-center">
      <div className="w-10 h-10 rounded-full bg-[#F7F7F7] dark:bg-slate-800 border border-[#E5E8EA] dark:border-slate-700 flex items-center justify-center mx-auto mb-3 text-[#2671F9]">
        <Icon className="w-4 h-4" />
      </div>
      <p className="text-sm font-semibold text-[#0F172A] dark:text-white">{title}</p>
      <p className="text-xs text-[#575353] dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button onClick={onAction} className={`mt-4 ${ui.btnPrimary}`}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
