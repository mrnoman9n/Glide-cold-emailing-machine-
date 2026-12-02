import React from 'react';
import { Moon, Sun } from 'lucide-react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

export function GlideLogoIcon({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Clean geometric GLIDE radial/aerodynamic emblem using brand palette */}
      <rect x="2" y="2" width="32" height="32" rx="9" fill="#2671F9" fillOpacity="0.1" />
      <path
        d="M8.5 19.5C8.5 13.701 13.201 9 19 9H27.5L23.5 14H19C15.9624 14 13.5 16.4624 13.5 19.5C13.5 22.5376 15.9624 25 19 25H23.2V20.5H18.5V16.8H27.5V27.2C25.1 28.9 22.2 29.8 19 29.8C13.201 29.8 8.5 25.188 8.5 19.5Z"
        fill="#2671F9"
      />
      <path d="M21.5 9L28 9L25.2 13H19.5L21.5 9Z" fill="#3DC8E3" />
      <circle cx="25.2" cy="11" r="1.4" fill="#5554D4" />
    </svg>
  );
}

export function BrandMark({ size = 'md', showTagline = false, className = '' }: BrandMarkProps) {
  const iconSize = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <GlideLogoIcon className={`${iconSize} shrink-0`} />
      <div className="leading-none">
        <div className={`font-display font-bold tracking-tight text-[#0F172A] dark:text-white ${textSize}`}>
          GLIDE
        </div>
        {showTagline && (
          <div className="text-[11px] font-medium text-[#575353] dark:text-slate-400 mt-0.5 whitespace-nowrap">
            AI Outreach Workspace
          </div>
        )}
      </div>
    </div>
  );
}

export type ThemeMode = 'light' | 'dark';

export function ThemeToggle({
  theme,
  onToggle,
  compact = false,
}: {
  theme: ThemeMode;
  onToggle: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={theme === 'dark' ? 'Switch to Light Workspace' : 'Switch to Dark Workspace'}
      aria-label={theme === 'dark' ? 'Switch to Light Workspace' : 'Switch to Dark Workspace'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E8EA] dark:border-slate-700/80 bg-white dark:bg-[#0F1629] text-[#575353] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white hover:bg-[#F7F7F7] dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 ${
        compact ? 'p-2' : 'px-3 py-1.5 text-xs font-medium'
      }`}
    >
      {theme === 'dark' ? (
        <>
          <Sun className="w-3.5 h-3.5 text-[#FEA00A]" />
          {!compact && <span>Light</span>}
        </>
      ) : (
        <>
          <Moon className="w-3.5 h-3.5 text-[#5554D4]" />
          {!compact && <span>Dark</span>}
        </>
      )}
    </button>
  );
}
