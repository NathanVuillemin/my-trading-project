export type SectionId = 'today' | 'book' | 'markets' | 'knowledge';
export type Page = { id: string; label: string; v1: string | null };
export type Section = { id: SectionId; label: string; pages: Page[] };

export const SECTIONS: Section[] = [
  { id: 'today', label: 'Today', pages: [{ id: 'today', label: 'Today', v1: 'index.html' }] },
  {
    id: 'book',
    label: 'My Book',
    pages: [
      { id: 'bias', label: 'Bias', v1: 'bias.html' },
      { id: 'trades', label: 'Trades', v1: 'trades.html' },
      { id: 'kill-switches', label: 'Kill Switches', v1: 'kill-switches.html' },
      { id: 'levels', label: 'Key Levels', v1: 'levels.html' },
      { id: 'ideas', label: 'Ideas', v1: 'ideas.html' },
      { id: 'review', label: 'Review', v1: 'review.html' },
      { id: 'scorecard', label: 'Scorecard', v1: 'scorecard.html' },
    ],
  },
  {
    id: 'markets',
    label: 'Markets',
    pages: [
      { id: 'regime', label: 'Regime', v1: 'regime.html' },
      { id: 'drivers', label: 'Drivers', v1: 'drivers.html' },
      { id: 'stress', label: 'Stress', v1: null },
      { id: 'positioning', label: 'Positioning', v1: 'positioning.html' },
      { id: 'countries', label: 'Countries', v1: 'countries.html' },
      { id: 'holdings', label: 'Holdings', v1: 'holdings.html' },
    ],
  },
  {
    id: 'knowledge',
    label: 'Knowledge',
    pages: [
      { id: 'playbook', label: 'Playbook', v1: 'playbook.html' },
      { id: 'technical', label: 'Technical Setup', v1: 'technical.html' },
    ],
  },
];

/** Where the top bar link for a section goes. */
export const sectionPath = (s: Section): string =>
  s.id === 'book' ? '/book/bias/USD' : s.id === 'today' ? '/today' : `/${s.id}/${s.pages[0].id}`;

export const pagePath = (s: Section, p: Page): string =>
  s.id === 'today' ? '/today' : s.id === 'book' && p.id === 'bias' ? '/book/bias/USD' : `/${s.id}/${p.id}`;
