'use client';

import { useState } from 'react';
import { Share2, Check } from 'lucide-react';

interface Props {
  title: string;
}

export function ShareButton({ title }: Props) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = window.location.href;
    if (navigator.share) {
      try { await navigator.share({ title, url }); } catch { /* cancelled */ }
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      onClick={share}
      className="inline-flex items-center gap-sm px-lg py-xs rounded-md text-sm font-medium text-dim border border-line-strong hover:border-accent hover:text-accent transition-colors cursor-pointer bg-transparent"
    >
      {copied ? <Check size={14} /> : <Share2 size={14} />}
      {copied ? 'Copied!' : 'Share'}
    </button>
  );
}
