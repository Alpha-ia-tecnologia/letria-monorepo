'use client';
import { useEffect, useRef } from 'react';

type Entry = { letriaSection?: string } | null;
/** Every area of the platform shares one address, so the area is kept in the browser history entry. */
function writeEntry(mode: 'pushState' | 'replaceState', section: string) {
  window.history[mode]({ ...window.history.state, letriaSection: section }, '');
}
/**
 * Makes the browser Back button walk through the areas of the platform, pause an activity and close
 * an open window, instead of leaving the platform. Reloading the page returns to the same area.
 */
export function useSectionHistory({ ready, section, sections, inActivity, onSection, closeWindow }: {
  ready: boolean; section: string; sections: string[]; inActivity: boolean; onSection: (section: string) => void;
  /** Closes or pauses whatever is open over the area; false when there is nothing open. */
  closeWindow: () => boolean;
}) {
  const current = useRef({ section, sections, onSection, closeWindow });
  const recorded = useRef<{ section: string; inActivity: boolean } | null>(null);
  const ignoreNext = useRef(false);
  useEffect(() => { current.current = { section, sections, onSection, closeWindow }; });

  useEffect(() => {
    if (!ready) return;
    const before = recorded.current;
    if (!before) {
      const saved = (window.history.state as Entry)?.letriaSection;
      const start = saved && current.current.sections.includes(saved) ? saved : section;
      recorded.current = { section: start, inActivity };
      writeEntry('replaceState', start);
      if (start !== section) current.current.onSection(start);
      return;
    }
    recorded.current = { section, inActivity };
    if (inActivity && !before.inActivity) writeEntry('pushState', section);
    else if (!inActivity && before.inActivity && section === before.section) { ignoreNext.current = true; window.history.back(); }
    else if (!inActivity && before.inActivity) writeEntry('replaceState', section);
    else if (section !== before.section) writeEntry('pushState', section);
  }, [ready, section, inActivity]);

  useEffect(() => {
    if (!ready) return;
    function back(event: PopStateEvent) {
      const saved = (event.state as Entry)?.letriaSection, now = current.current;
      if (!saved) return;
      // The address did not change: the framework must not reload the page.
      event.stopImmediatePropagation();
      if (ignoreNext.current) { ignoreNext.current = false; return; }
      // Back only closed the window, so the entry it removed is put back.
      if (now.closeWindow()) { writeEntry('pushState', now.section); return; }
      const target = now.sections.includes(saved) ? saved : now.sections[0];
      if (target === now.section) return;
      recorded.current = { section: target, inActivity: false };
      now.onSection(target);
      window.scrollTo(0, 0);
    }
    window.addEventListener('popstate', back, { capture: true });
    return () => window.removeEventListener('popstate', back, { capture: true });
  }, [ready]);
}
