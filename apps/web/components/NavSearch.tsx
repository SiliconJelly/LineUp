'use client';

import { useState, useEffect, useRef } from 'react';
import { Search } from 'lucide-react';

export function NavSearch() {
  const [q, setQ] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!q.trim()) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      window.dispatchEvent(new CustomEvent('lineup:search', { detail: q.trim() }));
      document.getElementById('turfs')?.scrollIntoView({ behavior: 'smooth' });
    }, 300);
    return () => clearTimeout(timer.current);
  }, [q]);

  return (
    <div className="hidden sm:flex items-center gap-xs flex-1 max-w-[300px] h-9 px-md rounded-pill bg-surface/50 border border-line text-sm transition-colors focus-within:border-accent">
      <Search size={14} className="text-faint shrink-0" />
      <input
        type="text"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search turfs…"
        className="flex-1 bg-transparent text-ink placeholder:text-faint outline-none text-sm font-body min-w-0"
      />
    </div>
  );
}
