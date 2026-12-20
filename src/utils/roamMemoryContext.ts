const TITLES = [
  '【悬着的话头（约好的/没说完的，想提就自然接起，别催促腔、别每次都提）】',
  '【长期记得的】',
  '【最近的】',
] as const;

function render(lanes: string[][]): string {
  return lanes.map((rows, index) => rows.length ? `${TITLES[index]}\n${rows.join('\n')}` : '')
    .filter(Boolean).join('\n\n');
}

/** 给轻量漫游连接取同一份记忆的小窗：完整行收口，并保留长期/近期两桶覆盖。 */
export function compactRoamMemoryContext(value: string, maxChars = 1000): string {
  const source = String(value || '').trim();
  const limit = Math.max(256, Math.floor(Number(maxChars) || 1000));
  if (!source || source.length <= limit) return source;
  const lanes: string[][] = [[], [], []];
  let lane = -1;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    const titleIndex = TITLES.indexOf(line as (typeof TITLES)[number]);
    if (titleIndex >= 0) { lane = titleIndex; continue; }
    if (lane >= 0 && line) lanes[lane].push(line);
  }
  if (!lanes.some((rows) => rows.length)) {
    const kept: string[] = [];
    for (const line of source.split(/\r?\n/).filter(Boolean)) {
      const trial = [...kept, line].join('\n');
      if (trial.length > limit) break;
      kept.push(line);
    }
    return kept.join('\n');
  }
  const picked: string[][] = [[], [], []];
  const cursor = [0, 0, 0];
  const order = [0, 1, 2, 1, 2];
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const index of order) {
      const line = lanes[index][cursor[index]];
      if (!line) continue;
      const trial = picked.map((rows, laneIndex) => laneIndex === index ? [...rows, line] : rows);
      if (render(trial).length <= limit) {
        picked[index].push(line);
        cursor[index] += 1;
        progressed = true;
      } else {
        cursor[index] = lanes[index].length;
      }
    }
  }
  return render(picked);
}
