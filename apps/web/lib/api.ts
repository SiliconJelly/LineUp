import type { Turf, Slot } from './types';

const BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:8080';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { next: { revalidate: 60 } });
  if (!res.ok) throw new Error(`API ${res.status}: ${path}`);
  return res.json() as Promise<T>;
}

export function getTurfs(): Promise<Turf[]> {
  return get('/api/public/turfs');
}

export function getSlots(night: string): Promise<Slot[]> {
  return get(`/api/public/turfs/slots?night=${night}`);
}

export function nightKey(now = new Date()): string {
  const h = now.getHours();
  const d = h < 6 ? new Date(now.getTime() - 86400_000) : now;
  return d.toISOString().slice(0, 10);
}

export function hourLabel(h: number): string {
  if (h === 0) return '12 AM';
  if (h < 12) return `${h} AM`;
  if (h === 12) return '12 PM';
  return `${h - 12} PM`;
}

export function taka(n: number): string {
  return `৳${n.toLocaleString('en-BD')}`;
}
