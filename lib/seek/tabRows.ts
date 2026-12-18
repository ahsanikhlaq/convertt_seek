'use client';

import { useEffect } from 'react';

const ROWS = '.tabs,.set-nav';

/**
 * Tab rows that scroll sideways on phones (a channel's tabs, Account settings): a soft fade on the side that has
 * more tabs (classes more-l / more-r, app/seek-fixes.css), and the selected tab kept scrolled into view.
 */
export function useTabRows() {
  useEffect(() => {
    const mark = (el: HTMLElement) => {
      const over = el.scrollWidth > el.clientWidth + 2;
      el.classList.toggle('more-l', over && el.scrollLeft > 2);
      el.classList.toggle('more-r', over && el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    };
    const showSelected = (el: HTMLElement) => {
      const on = el.querySelector<HTMLElement>('[aria-selected="true"],.on');
      if (!on || el.scrollWidth <= el.clientWidth + 2) return;
      const key = on.textContent ?? '';
      if (el.dataset.shown === key) return;
      el.dataset.shown = key;
      const l = on.offsetLeft - el.offsetLeft;
      if (l < el.scrollLeft + 8 || l + on.offsetWidth > el.scrollLeft + el.clientWidth - 40)
        el.scrollTo({ left: Math.max(0, l - 24), behavior: 'smooth' });
    };
    let raf = 0;
    const all = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() =>
        document.querySelectorAll<HTMLElement>(ROWS).forEach((el) => {
          showSelected(el);
          mark(el);
        }),
      );
    };
    const onScroll = (e: Event) => {
      const t = e.target;
      if (t instanceof HTMLElement && t.matches(ROWS)) mark(t);
    };
    const mo = new MutationObserver(all);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected', 'class'] });
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', all);
    all();
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', all);
    };
  }, []);
}
