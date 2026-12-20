import { useEffect, useState } from 'react';

export function useFloatingTaskOffset(selectors: string): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (!selectors) { setOffset(0); return; }
    let nodes: HTMLElement[] = [];
    const measure = () => setOffset(nodes.reduce((sum, node) => {
      const height = node.getBoundingClientRect().height;
      return sum + (height > 0 ? height + 12 : 0);
    }, 0));
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    const sync = () => {
      const next = selectors ? [...document.querySelectorAll<HTMLElement>(selectors)] : [];
      if (next.length !== nodes.length || next.some((node, index) => node !== nodes[index])) {
        observer?.disconnect(); nodes = next; nodes.forEach(node => observer?.observe(node));
      }
      measure();
    };
    sync();
    const mutations = new MutationObserver(sync);
    mutations.observe(document.body, { childList: true, subtree: true });
    return () => { observer?.disconnect(); mutations.disconnect(); };
  }, [selectors]);
  return offset;
}
