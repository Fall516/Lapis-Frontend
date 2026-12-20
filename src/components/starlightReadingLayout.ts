/** Center the complete silhouette + actual laid-out text, not either one alone. */
export function readingComposition(viewHeight: number, seedHeight: number, measuredTextHeight: number, topInset = 72) {
  const gap = Math.max(12, Math.min(22, viewHeight * .024));
  const bottomInset = 24;
  const available = Math.max(0, viewHeight - topInset - bottomInset);
  const textMaxHeight = Math.max(0, Math.min(viewHeight * .38, available - seedHeight - gap));
  const textHeight = Math.min(Math.max(0, measuredTextHeight), textMaxHeight);
  const total = seedHeight + gap + textHeight;
  const idealTop = viewHeight * .47 - total / 2;
  const top = Math.max(topInset, Math.min(idealTop, viewHeight - bottomInset - total));
  return { seedCenter: top + seedHeight / 2, textTop: top + seedHeight + gap, textHeight, textMaxHeight, gap, top, total };
}
