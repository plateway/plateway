import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './bits';
import { useStore } from '../store';

/** True while the page or a panel is being scrolled, and for a moment after. */
function useScrolling(on: boolean): boolean {
  const [scrolling, setScrolling] = useState(false);
  useEffect(() => {
    if (!on) return;
    let timer = 0;
    const onScroll = () => {
      setScrolling(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setScrolling(false), 700);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      clearTimeout(timer);
    };
  }, [on]);
  return on && scrolling;
}

type Props = {
  /** Opens the screenshot reader. Left out where there is nothing to import. */
  onImport?: () => void;
  goLabel: string;
  goIcon?: 'route' | 'home';
  onGo: () => void;
  goDisabled?: boolean;
  hint?: ReactNode;
};

/**
 * The Plan screen's two main buttons. Where they sit is a setting: a strip above
 * the tab bar (never covers a job), floating in the corner, or floating and
 * shrinking to round icons while the list scrolls.
 */
export function ActionBar({ onImport, goLabel, goIcon = 'route', onGo, goDisabled, hint }: Props) {
  const layout = useStore((s) => s.actionLayout);
  const small = useScrolling(layout === 'shrink');
  const cls = layout === 'strip' ? 'bar acts-strip' : `bar acts-float${small ? ' small' : ''}`;
  return (
    <div className={cls} data-layout={layout}>
      {hint && <p className="bar-hint">{hint}</p>}
      {onImport && (
        <button type="button" className="act" onClick={onImport}>
          <Icon name="image" size={20} />
          <span>Screenshots</span>
        </button>
      )}
      <button type="button" className="act go" disabled={goDisabled} onClick={onGo}>
        <Icon name={goIcon} size={22} />
        <span>{goLabel}</span>
      </button>
    </div>
  );
}
