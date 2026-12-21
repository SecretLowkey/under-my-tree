export type ThemeId = 'classic' | 'gold' | 'frost' | 'cabin';

export type ThemeDef = {
  id: ThemeId;
  label: string;
  note: string;
  sky: { zenith: string; horizon: string; haze: string; aurora: number; stars: number };
  fog: string;
  moon: { color: string; intensity: number };
  hemi: { sky: string; ground: string; intensity: number };
  snow: { base: string; shadow: string; glint: string };
  lights: { color: string; warmth: number; bulbs: string[] };
  garland: [string, string];
  needles: { deep: string; mid: string; tip: string };
  hearth: number; // off-camera warm fill
  ornaments: string[]; // palette for glass ornaments
  metal: string; // brass / silver accent
  boxes: [string, string][]; // [paper, ribbon]
  swatch: [string, string];
};

export const THEMES: Record<ThemeId, ThemeDef> = {
  classic: {
    id: 'classic', label: 'Classic Pine', note: 'tungsten gold · crimson',
    sky: { zenith: '#0c1f2a', horizon: '#2c4a52', haze: '#3a3328', aurora: 0, stars: 0.8 },
    fog: '#1b3036',
    moon: { color: '#d3e4ee', intensity: 1.9 },
    hemi: { sky: '#67909a', ground: '#2a2620', intensity: 1.0 },
    snow: { base: '#dfe7e6', shadow: '#5f7476', glint: '#ffffff' },
    lights: { color: '#ffd28a', warmth: 1, bulbs: ['#ff2a2a', '#22d65a', '#ffb52e', '#2f7bff', '#ffd9a0', '#ff2a2a', '#ffb52e'] },
    garland: ['#c4141b', '#e0b04a'],
    needles: { deep: '#0a1d16', mid: '#16392a', tip: '#2f5e43' },
    hearth: 0.25,
    ornaments: ['#c4141b', '#d4a64a', '#1d6b3a', '#e8e1d0', '#9e1016'],
    metal: '#c79a46',
    boxes: [['#b3171d', '#e8c46a'], ['#f3ecdc', '#c4141b'], ['#1d5a33', '#e8c46a'], ['#a7865c', '#c4141b']],
    swatch: ['#16392a', '#ffd28a'],
  },
  gold: {
    id: 'gold', label: 'Midnight Gold', note: 'champagne brass · ivory',
    sky: { zenith: '#0a1226', horizon: '#283a5a', haze: '#3a3324', aurora: 0, stars: 1 },
    fog: '#18233a',
    moon: { color: '#d8e0f2', intensity: 1.8 },
    hemi: { sky: '#62729c', ground: '#262016', intensity: 0.95 },
    snow: { base: '#e7e6e0', shadow: '#5d6478', glint: '#fff6dc' },
    lights: { color: '#f6dfae', warmth: 0.85, bulbs: ['#ffe2a8', '#ffd07a', '#fff1d6', '#ffc35c'] },
    garland: ['#e7c77d', '#f7f0df'],
    needles: { deep: '#0a1712', mid: '#18332a', tip: '#3a5a47' },
    hearth: 0.15,
    ornaments: ['#efe7d4', '#cfae6b', '#f7f0df', '#a88a4e'],
    metal: '#d8b878',
    boxes: [['#f1ead9', '#c9a35a'], ['#141c2e', '#d8b878'], ['#c9a35a', '#f1ead9'], ['#e9dcc0', '#a88a4e']],
    swatch: ['#111a2b', '#f6dfae'],
  },
  frost: {
    id: 'frost', label: 'Frosted North', note: 'aurora · silver frost',
    sky: { zenith: '#0b1a2c', horizon: '#2f5266', haze: '#2c4a50', aurora: 1, stars: 0.9 },
    fog: '#1d3540',
    moon: { color: '#dff0fa', intensity: 2.0 },
    hemi: { sky: '#76a0b4', ground: '#1f292e', intensity: 1.05 },
    snow: { base: '#e6f0f5', shadow: '#5c7a8c', glint: '#e8fbff' },
    lights: { color: '#dcecff', warmth: 0.2, bulbs: ['#bfe3ff', '#ffffff', '#7fc4ff', '#c8fff0', '#ff5a6e'] },
    garland: ['#d9e6ee', '#ff5a6e'],
    needles: { deep: '#0a1a1b', mid: '#183a3a', tip: '#3e6866' },
    hearth: 0,
    ornaments: ['#c9d8e2', '#7fa6bd', '#e9f1f6', '#5d8aa3'],
    metal: '#c3ccd4',
    boxes: [['#dfe9ef', '#7fa6bd'], ['#1d3a4a', '#c3ccd4'], ['#9cb9c9', '#f1f6f9'], ['#f1f6f9', '#5d8aa3']],
    swatch: ['#18303d', '#9fe3c9'],
  },
  cabin: {
    id: 'cabin', label: 'Cozy Cabin', note: 'hearth amber · ruby brass',
    sky: { zenith: '#1a1418', horizon: '#423026', haze: '#5a3a22', aurora: 0, stars: 0.5 },
    fog: '#2c2019',
    moon: { color: '#ead8c2', intensity: 1.3 },
    hemi: { sky: '#806050', ground: '#2c1c14', intensity: 0.95 },
    snow: { base: '#eee2d4', shadow: '#7a5e52', glint: '#fff1dc' },
    lights: { color: '#ffbf6b', warmth: 1.2, bulbs: ['#ff3b22', '#ffb347', '#ff7a1a', '#3ad06a', '#ffd27a'] },
    garland: ['#9e1a1d', '#d2a04a'],
    needles: { deep: '#0d1a12', mid: '#1f3a26', tip: '#46613a' },
    hearth: 1,
    ornaments: ['#7b1620', '#b07a34', '#5b0f18', '#c9933f'],
    metal: '#b8843d',
    boxes: [['#6d1a1d', '#c9933f'], ['#c8a57a', '#6d1a1d'], ['#2c3a24', '#c9933f'], ['#e7d7bf', '#7b1620']],
    swatch: ['#2b1a14', '#ffbf6b'],
  },
};

export const THEME_LIST = Object.values(THEMES);
