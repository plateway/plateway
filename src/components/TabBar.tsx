import { Icon } from './bits';
import { useStore, type View } from '../store';

type Tab = { view: View; label: string; icon: Parameters<typeof Icon>[0]['name'] };

const DRIVER_TABS: Tab[] = [
  { view: 'setup', label: 'Plan', icon: 'route' },
  { view: 'history', label: 'History', icon: 'history' },
  { view: 'pay', label: 'Pay', icon: 'pound' },
  { view: 'expenses', label: 'Expenses', icon: 'receipt' },
  { view: 'settings', label: 'Settings', icon: 'cog' },
];
// A lift driver has no pay, history or expenses in the app.
const LIFT_TABS: Tab[] = [DRIVER_TABS[0], DRIVER_TABS[4]];

export const VIEW_TITLE: Partial<Record<View, string>> = { setup: 'Plan', history: 'History', pay: 'Pay', stats: 'Stats', expenses: 'Expenses', settings: 'Settings' };

/** The sections of the app, along the bottom of the screen. */
export function TabBar() {
  const role = useStore((s) => s.role);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const tabs = role === 'driver' ? DRIVER_TABS : LIFT_TABS;
  return (
    <nav className="tabbar" aria-label="Sections" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
      {tabs.map((t) => (
        <button key={t.view} type="button" className={`tab${view === t.view || (t.view === 'pay' && view === 'stats') ? ' on' : ''}`} aria-current={view === t.view || (t.view === 'pay' && view === 'stats') ? 'page' : undefined} onClick={() => (setView(t.view), window.scrollTo(0, 0))}>
          <i>
            <Icon name={t.icon} size={22} />
          </i>
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
