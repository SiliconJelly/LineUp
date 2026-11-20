import { tier as tiers } from '@/theme/tokens';

import { career } from './game';
import type { Game, Player } from './types';

/**
 * The player card: an overall rating and six attributes built from what
 * actually happened on the pitch (goals, assists, clean sheets and peer
 * ratings from refereed games) plus what teammates endorse you for. Same
 * inputs, same card, so it can't be gamed by editing a profile.
 */

export type CardTier = keyof typeof tiers;

export const positionName = { GK: 'Keeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' } as const;
export type Attr = { key: string; label: string; value: number };

const clamp = (n: number) => Math.max(30, Math.min(97, Math.round(n)));

export function playerCard(p: Player, games: Record<string, Game>) {
  const { stats: s, form } = career(p, games);
  const m = Math.max(1, s.matches);
  const end = (...labels: string[]) => labels.reduce((n, l) => n + (p.endorsements.find((e) => e.label === l)?.count ?? 0), 0);
  const gpg = s.goals / m;
  const apg = s.assists / m;
  const cs = s.cleanSheets / m;
  const base = 52 + (s.rating - 6) * 9;
  const youth = p.age < 24 ? 6 : p.age > 29 ? -4 : 2;
  const pos = p.position;

  let attrs: Attr[];
  let overall: number;
  if (pos === 'GK') {
    const div = clamp(base + cs * 35 + end('Shot stopping') * 0.6 + 6);
    const han = clamp(base + cs * 30 + end('Calm') * 0.8 + 2);
    const kic = clamp(base + end('Distribution') * 0.9 + s.assists * 0.4 - 4);
    const ref = clamp(base + end('Shot stopping') * 0.7 + s.motm * 0.5 + 4);
    const spd = clamp(base + youth - 8);
    const psn = clamp(base + cs * 25 + (s.reliability - 80) * 0.3);
    attrs = [
      { key: 'DIV', label: 'Diving', value: div },
      { key: 'HAN', label: 'Handling', value: han },
      { key: 'KIC', label: 'Kicking', value: kic },
      { key: 'REF', label: 'Reflexes', value: ref },
      { key: 'SPD', label: 'Speed', value: spd },
      { key: 'POS', label: 'Positioning', value: psn },
    ];
    overall = div * 0.22 + han * 0.2 + ref * 0.24 + psn * 0.2 + kic * 0.1 + spd * 0.04;
  } else {
    const pac = clamp(base + end('Pace') * 0.8 + youth + (pos === 'FWD' ? 6 : pos === 'DEF' ? -2 : 0));
    const sho = clamp(base + gpg * 40 + end('Finishing') * 0.6 + (pos === 'FWD' ? 6 : pos === 'DEF' ? -12 : 0));
    const pas = clamp(base + apg * 45 + end('Passing', 'Vision') * 0.6 + (pos === 'MID' ? 6 : 0));
    const dri = clamp(base + end('Dribbling') * 0.8 + gpg * 12 + (pos === 'DEF' ? -6 : 3));
    const def = clamp(base + cs * 40 + end('Tackling', 'Organiser', 'Leadership') * 0.6 + (pos === 'DEF' ? 12 : pos === 'FWD' ? -18 : -4));
    const phy = clamp(base + (s.reliability - 80) * 0.5 + end('Work rate', 'Stamina', 'Engine') * 0.6 + Math.min(m, 120) * 0.05);
    attrs = [
      { key: 'PAC', label: 'Pace', value: pac },
      { key: 'SHO', label: 'Shooting', value: sho },
      { key: 'PAS', label: 'Passing', value: pas },
      { key: 'DRI', label: 'Dribbling', value: dri },
      { key: 'DEF', label: 'Defending', value: def },
      { key: 'PHY', label: 'Physical', value: phy },
    ];
    const w =
      pos === 'FWD'
        ? [0.18, 0.3, 0.12, 0.22, 0.04, 0.14]
        : pos === 'MID'
          ? [0.1, 0.15, 0.3, 0.2, 0.1, 0.15]
          : [0.12, 0.04, 0.12, 0.08, 0.42, 0.22];
    overall = attrs.reduce((n, a, i) => n + a.value * w[i], 0);
  }

  const ovr = clamp(overall);
  const wins = form.filter((r) => r === 'W').length;
  // Four wins in the last five lights the card up.
  const inForm = form.length >= 5 && wins >= 4;
  const t: CardTier = inForm ? 'floodlit' : ovr >= tiers.gold.min ? 'gold' : ovr >= tiers.silver.min ? 'silver' : 'bronze';
  return { ovr, attrs, tier: t, inForm, stats: s, form };
}

export type Achievement = { id: string; icon: string; title: string; detail: string; earned: boolean; progress: number };

/** Milestones worth sharing. Locked ones show how close you are. */
export function achievements(p: Player, games: Record<string, Game>): Achievement[] {
  const { stats: s } = career(p, games);
  const hatTrick = Object.values(games).some((g) => g.events.filter((e) => e.type === 'goal' && e.playerId === p.id).length >= 3);
  const list = [
    { id: 'apps', icon: 'shield-star', title: 'Half century', detail: '50 games played', value: s.matches, goal: 50 },
    { id: 'goals', icon: 'target', title: 'Sharpshooter', detail: '25 goals', value: s.goals, goal: 25 },
    { id: 'assists', icon: 'shoe-cleat', title: 'Playmaker', detail: '25 assists', value: s.assists, goal: 25 },
    { id: 'motm', icon: 'star-four-points', title: 'Main character', detail: 'Best on pitch 10 times', value: s.motm, goal: 10 },
    { id: 'reliable', icon: 'clock-check', title: 'Always there', detail: 'Turns up 90% of the time', value: s.reliability, goal: 90 },
    { id: 'cs', icon: 'wall', title: 'Brick wall', detail: '10 clean sheets', value: s.cleanSheets, goal: 10 },
    { id: 'hattrick', icon: 'fire', title: 'Hat-trick', detail: 'Three goals in one game', value: hatTrick ? 1 : 0, goal: 1 },
  ];
  return list
    .map((a) => ({ id: a.id, icon: a.icon, title: a.title, detail: a.detail, earned: a.value >= a.goal, progress: Math.min(1, a.value / a.goal) }))
    .sort((a, b) => Number(b.earned) - Number(a.earned) || b.progress - a.progress);
}
