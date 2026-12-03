'use client';

import { useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';

export function HeroSearch() {
  const [q, setQ] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent('lineup:search', { detail: q.trim() }));
    document.getElementById('turfs')?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <form
      onSubmit={submit}
      className="flex items-center w-full max-w-[500px] h-[52px] rounded-pill bg-surface/80 border border-line pl-xl pr-1.5 backdrop-blur-sm transition-colors focus-within:border-accent"
    >
      <Search size={18} className="text-faint shrink-0 mr-md" />
      <input
        type="text"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by turf name or area…"
        className="flex-1 bg-transparent text-ink placeholder:text-faint outline-none text-base font-body min-w-0"
      />
      <button
        type="submit"
        className="h-10 px-xl rounded-pill bg-linear-to-r from-action-from to-action-to text-on-action font-semibold text-sm shrink-0 cursor-pointer transition-opacity hover:opacity-90"
      >
        Find a slot
      </button>
    </form>
  );
}
