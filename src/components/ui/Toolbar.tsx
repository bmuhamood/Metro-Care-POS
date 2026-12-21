import React from 'react';
import { Search, List, LayoutGrid } from 'lucide-react';

export type ViewMode = 'list' | 'grid';

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

export const SearchBox: React.FC<SearchBoxProps> = ({
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
}) => (
  <div className={`relative flex-1 min-w-[180px] ${className}`}>
    <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent outline-none text-slate-800 dark:text-white"
    />
  </div>
);

interface ViewToggleProps {
  view: ViewMode;
  onChange: (view: ViewMode) => void;
  className?: string;
}

export const ViewToggle: React.FC<ViewToggleProps> = ({ view, onChange, className = '' }) => (
  <div className={`flex items-center bg-slate-100 dark:bg-slate-700 rounded-lg p-1 ${className}`}>
    <button
      type="button"
      onClick={() => onChange('list')}
      title="List view"
      className={`p-2 rounded-md transition-colors ${
        view === 'list'
          ? 'bg-white dark:bg-slate-800 shadow-sm text-emerald-500'
          : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
      }`}
    >
      <List size={16} />
    </button>
    <button
      type="button"
      onClick={() => onChange('grid')}
      title="Grid view"
      className={`p-2 rounded-md transition-colors ${
        view === 'grid'
          ? 'bg-white dark:bg-slate-800 shadow-sm text-emerald-500'
          : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
      }`}
    >
      <LayoutGrid size={16} />
    </button>
  </div>
);