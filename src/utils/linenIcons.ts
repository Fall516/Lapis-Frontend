import { createLucideIcon, type IconNode, type LucideIcon } from 'lucide-react';

/** Original line drawings. No filters, fills or animation: small icons remain legible at 18–24px. */
function ink(name: string, paths: string[]): LucideIcon {
  return createLucideIcon(`Linen${name}`, paths.map((d, i) => ['path', { d, key: String(i), strokeWidth: '1.65', fill: 'none' }]) as IconNode);
}

// A gently oval, tilted outline with two small solid dots. The button face stays transparent.
export const LINEN_BUTTON_OUTLINE = 'M20.8 11.7c.3 5.4-3.4 9-8.6 9.1-5.3.1-9.1-3.5-9-8.7C3.3 6.9 6.6 3.2 11.8 3c5.1-.2 8.8 3.5 9 8.7Z';
export const LINEN_BUTTON_TRANSFORM = 'rotate(76 12 12) translate(12 12) scale(1 .9) translate(-12 -12)';
export const LINEN_BUTTON_DOTS = [{ cx: 9.6, cy: 11.9, r: 0.8 }, { cx: 14.5, cy: 12, r: 0.8 }];
export const LinenButton = createLucideIcon('LinenButton', [
  ['path', { d: LINEN_BUTTON_OUTLINE, key: 'outline', fill: 'none', strokeWidth: '1.85', transform: LINEN_BUTTON_TRANSFORM }],
  ...LINEN_BUTTON_DOTS.map((dot, i) => ['circle', { ...dot, key: `dot-${i}`, fill: 'currentColor', stroke: 'none', transform: LINEN_BUTTON_TRANSFORM }]),
] as IconNode);
export const LinenHome = ink('Home', ['M3.5 10.4 11.8 3.5l8.6 7.2', 'M5.4 9.4 5.7 20l5 .2-.1-6.5 3.9.1.2 6.2 4.1-.3-.1-10.1']);
export const LinenRoam = ink('Roam', ['M5 20c-4-5.8 13.7-4 12.5-9.4-.5-2.1-4.5-1.2-4.5 1', 'M5.3 6.4C7 4.5 9.7 4.7 11 6.1 9.7 7.9 7.2 8.2 5.3 6.4Zm.5.1L4 3.6m1.8 2.9L4.4 9.6', 'M17.8 3.5v3m-1.5-1.4h3']);
export const LinenSpace = ink('Space', ['m3.8 7.2 8.1-3.7 8.3 3.7-8.2 4.1-8.2-4.1Z', 'm4.2 7.5.2 10 7.7 3 7.5-3.5.3-9.4M12 11.4l.1 9', 'm8.1 5.4 8 3.9']);
export const LinenSettings = ink('Settings', ['M5 3.8 4.7 20.2M12 4l.1 16.2M19.1 4l-.3 16', 'M2.9 8.4h4.4M9.9 15.2h4.2M17 9.9h4']);
const diary = ink('Diary', ['M5.5 3.8 18.8 4l-.4 16-12.8.1c-2.7-.3-2.6-3.8-.1-4.1l12.6.1M5.1 4 5 16M8.8 8h6.1m-6.2 3.6h4.1']);
const mood = ink('Mood', ['M20.1 12c.1 5-3.4 8.5-8.2 8.3-4.8.1-8.1-3.4-8.2-8.2C3.8 7 7 3.7 12 3.8c4.8-.1 8.3 3.1 8.1 8.2Z', 'M8.1 9.2v.8m7.5-.8v.8M8.2 14.4c2 3 5.7 3.1 7.6-.1']);
const leaf = ink('Leaf', ['M5.1 19c-2.3-6.4.7-13 13.6-14.8 1 11.5-4.7 15.1-13.6 14.8Zm.1-.1 9-9.1M8.7 15.3l-.2-4.1m.2 4.1 4.6.2']);
const note = ink('Note', ['M5.1 4.2 19 4l-.2 12.3-4.1 4-9.9-.3.3-15.8ZM14.7 20.3l.2-4.2 3.9.2', 'M8.4 8h7.1m-7 3.8h5.1']);
const chat = ink('Chat', ['M19.9 10.7c.4 5.3-3.4 7.6-8 7.2l-5.5 2.2.6-4C2.3 13.9 2.4 8 6 5.5c4.5-3 13.3-1.7 13.9 5.2Z', 'M7.4 10.2h.1m4.3-.1h.1m4.1.2h.1']);
const phone = ink('Phone', ['M7 3.2 17.1 3l-.3 18-10.1-.2L7 3.2ZM7.1 6h9.6M10.7 17.8h2.3']);
const clock = ink('Clock', ['M20.4 11.8c.1 5-3.4 8.4-8.6 8.6-5 .1-8.5-3.8-8.3-8.6.1-4.8 3.7-8.1 8.6-8.2 4.7-.2 8.2 3.4 8.3 8.2Z', 'M11.8 6.8 12 12l3.8 2.1']);
const door = ink('Door', ['M4.7 20.5 19.5 20M6.5 20.2 6.1 3.8l11.4.2.4 16.2M13.9 11.8h.2']);
const album = ink('Album', ['M4.2 5.7 18 4l1.8 15-13.9 1.5L4.2 5.7Z', 'M7.4 15.7 11 10.9l3.2 2.9 2.3-2.2 1.3 4.4M7.5 8.7h.2']);
const star = ink('Star', ['m11.9 3.1 2.6 5.7 6.2 1.1-4.5 4.1.8 6.3-5.2-3.2-5.7 2.7 1.2-5.9-4.2-4.4 6.2-.7 2.6-5.7Z']);
const moon = ink('Moon', ['M15.7 3.8c-2.3 4.2-1.7 9.1 4.4 11.1-2.2 5.6-9.3 6.5-13 2.9-4.5-4.5-1.7-12.8 4.3-13.6M18.4 4v3.2m-1.6-1.5H20']);
const sprout = ink('Sprout', ['M12.2 20.3 12 11M12 12C5 12.7 3.5 7.8 4.2 4.8c5 .1 8.2 2.1 7.8 7.2Zm0 .1c6.4.2 8.7-3.5 7.8-6.9-4.8 0-7.2 2.5-7.8 6.9Z']);
const music = ink('Music', ['M9 17.5 8.7 5.6l10.1-2-.2 12.7M9 9l9.6-1.9', 'M9 17.5c-.2-3.4-7.5-1.9-6.7 1.4.7 2.5 6.8 1.6 6.7-1.4Zm9.6-1.2c-.2-3.3-7-1.9-6.4 1.3.5 2.4 6.4 1.6 6.4-1.3Z']);
const book = ink('Book', ['M12 6.5C9 4.1 6.2 3.7 3.5 4.3l.4 14c2.9-.6 5.5 0 8.1 2 2.5-2.2 5.3-2.6 8.2-2.1l.3-14c-3.1-.2-5.4.3-8.5 2.3Zm0 .2.1 13.3']);
const calendar = ink('Calendar', ['M4 6.1 20 6l-.4 14-15.4.1L4 6.1ZM8 3v5m8-5v5M4.2 10.6h15.5M8 14.3h.2m4 .1h.2m3.8-.1h.2M8.1 17.3h.2']);
const bell = ink('Bell', ['M6.9 10c0-7.4 9.9-7.5 10.1-.1l.3 5.2 2.1 2.1-14.7.1L6.9 15V10ZM10 20c1.2 1.1 3.1 1.1 4.1-.1M11.9 2.7v1.8']);
const scissors = ink('Scissors', ['M5.8 13.4c-4.5 0-4.4 6.4 0 6.4s4.5-6.4 0-6.4Zm12.4 0c-4.4 0-4.5 6.4 0 6.4s4.4-6.4 0-6.4Z', 'm7.5 13.9 10-10.4M16.6 14 6.5 3.6']);
const bag = ink('Bag', ['M5.2 7.6 19 7.4l1.2 12.7-16.5.2L5.2 7.6ZM8.5 8V6c0-4 7-4 7 .1v2.1M9 13h6']);
const pen = ink('Pen', ['m4 20 1.2-5.1L16.4 3.7l4 3.8L9.1 18.8 4 20ZM5.2 14.9l3.9 3.9M14.1 6l3.9 3.7']);
const path = ink('Path', ['M4 18.3c3.3-9 12.6 4.5 15.7-7.4M4 4.7v5.6m-2.2-2.6h4.6M17.6 3.7l3.2 2.1-3.4 2.3']);
const garden = ink('Garden', ['M11.9 20.5v-9M12 7c-6-7-11 2.8-3.8 3.9-2.8 7.2 8.7 7.1 7.3.1 8.1-.2 2.7-11.5-3.5-4Z', 'M12 17c3.8-2.2 5.8-1.7 7.2-.9-1.4 2.8-4.5 3.8-7.2.9']);
const cup = ink('Cup', ['M4.4 7.1 17 7l-.6 8.6c-.6 4.2-10.6 4.4-11.2 0l-.8-8.5ZM17 8.3c7-1 6.8 6.8-.1 6M3 21h17M8 2.6v1.5m5-1.5v1.5']);
const dice = ink('Dice', ['M5 4.2 19 4l.8 15.5-15.5.7L5 4.2ZM8.3 8.3h.2m7.1-.1h.2M12 12h.2m-4 3.9h.2m7.1-.1h.2']);
const fish = ink('Fish', ['M4.2 12c4.5-7.2 10.8-6.9 14-.2l3.1-3.4-.1 7.1-3-3.7c-3.2 6.9-9.5 7.6-14 .2ZM8.4 11.1h.2']);
const list = ink('List', ['M4 6.5 5.5 8 8 4.9m3 .9h8.5M4 13l1.5 1.5L8 11.3m3 1h8.2M4.5 19h2M11 19h8.6']);
const wallet = ink('Wallet', ['M4.1 6 18 3.9v3.9M4.1 6.1c-1.1 0-1.2 2 .1 2h15.7l.1 12-16.1.2-.2-12.6M20 12.1h-5.4l.1 4h5.2M17 14h.2']);
const terminal = ink('Terminal', ['M3.5 4.8 20.3 5l-.1 14.4-16.5-.2L3.5 4.8ZM7 9l3.1 3-3 3m6 .1h4']);
const cloud = ink('Cloud', ['M6 17.4c-6 0-6.2-8 .5-8.3C8 2 18 3.3 18.2 10c6 1 5.6 7.6-.1 7.4L6 17.4Z']);
const sun = ink('Sun', ['M16.4 12c.1 6-9.1 6-9 .1-.1-6 9-6.1 9-.1ZM12 2.2v2m0 15.4v2M2.2 12h2m15.4 0h2M5 5l1.5 1.5M17.6 17.6l1.5 1.5M5 19l1.5-1.5M17.6 6.4 19.1 5']);
const cat = ink('Cat', ['M5 9 4.6 3.8l5.7 3.1h3.5l5.3-3 .1 5.9c5 12.7-18.3 13.1-14.2-.8ZM8.4 12h.2m6.7 0h.2M10.9 15h2.2']);
const watch = ink('Watch', ['M8.4 7 8.7 2.5h6.9l.4 4.4M8.5 17l.2 4.5h6.9l.4-4.5', 'M18.2 12c0 8-12.5 8-12.5.1S18.2 4 18.2 12ZM12 8.6v3.6l2.5 1.5']);
const globe = ink('Globe', ['M20.3 12c0 11-16.8 11-16.6 0-.1-11 16.8-11 16.6 0ZM3.8 11.8h16.3M11.8 3.7c-6.2 5.2-5.5 11.7.1 16.8 5.8-5.4 6-11.6-.1-16.8Z']);
const scale = ink('Scale', ['M5.4 4.2 18.5 4l1 16.1-15 .1.9-16ZM8 8.2c2.1-2.2 6-2.2 8.1-.1l-4.1 4L8 8.2ZM12 7.3V10']);
const key = ink('Key', ['M11.1 8.2c0 7.1-10.9 7.1-10.9 0s11-7.1 10.9 0ZM10 11l9.4 9.4M15.3 16.3l2.1-2.1m.7 4.9 2.1-2.1']);
const people = ink('People', ['M10.3 7c0 5.6-8.5 5.6-8.5 0s8.6-5.6 8.5 0ZM1.8 20v-2c0-6.5 9-6.5 9 0v2M17 4c6 .1 6 7.9 0 8m-.3 2.7c5 0 5.8 1.5 5.5 5.3']);
const chart = ink('Chart', ['M4 3.7 4.2 20h16.1M8.2 15.8v-3m4.2 3v-6m4.2 6V6.6']);
const ribbon = ink('Ribbon', ['M6 3.7 18 4l-.3 16-5.8-4.1-6 4.3L6 3.7ZM9.2 7h5.6m-5.5 3h4']);
const bench = ink('Bench', ['M3.7 4.1 20.3 4l.1 11.5-16.7.2V4.1ZM12 15.5V20m-4.7.1h9.3M3.7 8h16.6']);
const stamp = ink('Stamp', ['M8 12.3V7.6c-3.2-5.4 11.4-5.4 8.1 0v4.8M5 12.3h14l.8 5.5H4.3L5 12.3ZM4 21h16']);
const envelope = ink('Envelope', ['M3.8 5.8 20.3 6l-.2 13.1-16.4-.2L3.8 5.8ZM4 6.1l8 7 8.1-7M4 18.7l5.4-6.4m5.3.1 5.4 6.3']);
const thread = ink('Thread', ['M5.1 4h13.5m-13.5 16h13.5M7.2 4.2 7 19.8M16.6 4.3l.3 15.5M7 7.4l9.7 2.8M7 11.3l9.8 2.9M7 15.2l9.6 2.7']);
const lantern = ink('Lantern', ['M8 6c-1.6-5.8 9.7-5.8 8.1 0M6.1 6.1h12l1.4 14-14.9-.1 1.5-13.9ZM9 9l-.7 8.6m7-8.6.4 8.6M4.6 17.7h14.8']);
const shell = ink('Shell', ['M11.9 20C-5.1 11.2 5 1.7 12 6 18.8 1.8 29 11.1 11.9 20ZM12 6v14M6.4 7.4 12 20m5.5-12.6L12 20']);
// 一一〇六批·塔罗：两张微微错开的牌，上面一张画一颗小星——亚麻线稿同款细线，不撞牌匣/收藏星。
const tarotCards = ink('Tarot', ['M7.2 5.3 15.8 4l2.2 13.4-8.6 1.4L7.2 5.3Z', 'M5.6 7.6 4.3 19.5l7.9 1.1', 'm11.6 8.6.8 1.8 1.9.3-1.4 1.3.4 1.9-1.7-1-1.7.9.4-1.9-1.4-1.3 1.9-.2.8-1.8Z']);

export const LINEN_FEATURE_ICONS: Record<string, LucideIcon> = {
  diary, mood, weight: scale, pet: cat, dailyplan: sun, mumble: note, phone, wearable: watch,
  room: door, 'smart-home': LinenHome, worlds: globe, memory: album, collections: star,
  concerns: ribbon, timeline: clock, 'companion-space': thread, persona: stamp, 'persona-box': LinenSpace,
  dream: moon, 'capability-footprint': path, 'relationship-map': people, music, read: book,
  countdown: calendar, 'wishing-well': shell, doi: key, parlor: cup, games: dice, fishing: fish,
  farming: sprout, forum: chat, 'galatea-garden': garden, roaming: LinenRoam, tarot: tarotCards, todo: list,
  assistant: lantern, renewals: bell, workbench: bench, money: wallet, ledger: pen, backup: bag,
  'code-terminal': terminal, 'notif-center': envelope, 'annual-report': chart,
};

// Keep this small vocabulary available to nav/brand surfaces without importing any application state.
export { leaf as LinenLeaf, scissors as LinenScissors, cloud as LinenCloud };
