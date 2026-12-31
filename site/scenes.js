// Where the camera stands and how the cables lie, for each picture on the site.
import { CABLES } from './strip.js';
import { SAMPLES } from './events.js';
const left = (z) => [-60, 0.33, z];
const spot = {
  // plug in outlet 1 to 4: the cable leaves over the back and lies down side by side with the others
  wide: [{ exit: left(-7), land: { at: [-21, 0.33, -6.4], dir: [-1, 0, 0.04] } }, { exit: left(-11), land: { at: [-17, 0.33, -10.2], dir: [-1, 0, 0.04] } }, { exit: left(-15), land: { at: [-13, 0.33, -14], dir: [-1, 0, 0.04] } }, { exit: left(-19), land: { at: [-8, 0.33, -17.8], dir: [-1, 0, 0.04] } }],
  tall: [{ exit: left(-1), land: { at: [-14, 0.33, -4], dir: [-1, 0, 0.06] } }, { exit: left(4.5), land: { at: [-11.6, 0.33, 1.6], dir: [-1, 0, 0.06] } }, { exit: left(10), land: { at: [-9.2, 0.33, 7.2], dir: [-1, 0, 0.06] } }, { exit: left(15.5), land: { at: [-6.6, 0.33, 12.8], dir: [-1, 0, 0.06] } }],
};
const rest = { wide: { rest: { at: [-6.4, 1.2, 4.7], turn: -0.36, flag: [1, 0, 0] }, low: [-19, 0.33, 9.5] }, tall: { rest: { at: [-7.4, 1.2, 3], turn: -0.3, flag: [1, 0, 0] }, low: [-14, 0.33, 9] } };
export const team = (shape, people) => people.map(([name, color, socket, home], i) => { const s = spot[shape][home ?? socket], r = rest[shape]; return { name, color: CABLES[color], socket, home: home ?? socket, exit: s.exit, land: { ...s.land, low: r.low }, rest: r.rest }; });

for (const v of ['wide', 'tall']) spot[v].forEach(Object.freeze);
export const HERO = {
  wide: { fov: 16.9, elev: 38, dist: 105, aim: [-2.7, 8.1, 0], fade: [0, 0, 0.04, 0], yaw: -0.27, range: [-0.7, -0.04], spill: 0.34, cord: [18.9, 7.6, 3], cordDir: [-0.12, 0, 1], cordOut: 6.5, cordIn: 9 },
  tall: { fov: 18.6, elev: 50, dist: 92, arch: 0.3, aim: [0, 2.9, 0], yaw: -1.1, flag: -0.12, range: [-1.45, -0.75], cord: [9.8, 17.5, 1.5], cordDir: [-0.8, 0, 0.8], cordOut: 2.4, cordIn: 3.5 },
};
HERO.wide.spots = spot.wide; HERO.tall.spots = spot.tall;
export const HERO_TEAM = [['Ada', 'pink', 0], ['Grace', 'sky', 1], ['Linus', 'green', null, 2]];

export const CASING = {
  wide: { fov: 12.4, elev: 36, dist: 90, aim: [-3.6, 4.4, 0], fade: [0, 0, 0.08, 0.08], yaw: 0.2, flag: 0.1, range: [-0.25, 0.7], cordOff: [21, -5, 60, -4] },
  tall: { fov: 18.6, elev: 50, dist: 94, fade: [0, 0, 0.06, 0], arch: 0.3, aim: [0, 3.4, 0], yaw: -1.02, flag: -0.12, range: [-1.4, -0.7], cordOff: [12.5, 14.5, 40, 17] },
};
// On the landing page the strip leaves room for a phone on the right.
export const BESIDE = {
  wide: { ...CASING.wide, fov: 12.25, dist: 120, elev: 37, aim: [9.8, 5.4, 0], fade: [0, 0, 0, 0.05], yaw: 0.16, range: [-0.3, 0.5], cordOff: [21, -5, 60, -5] },
  tall: CASING.tall,
};
CASING.wide.spots = BESIDE.wide.spots = spot.wide; CASING.tall.spots = spot.tall;
export const EVENTS = Object.fromEntries(Object.entries(SAMPLES).map(([id, e]) => [id, e.team.map((p, i) => [p.name, p.color, i])]));
// the phone pictures keep one shape: 390 wide by this
export const TALL_H = { hero: 430, casing: 440 };
// Connecting: her outlet up close, the first one on the strip, with room for a big plug and a loose cable.
export const CONNECT = {
  wide: { layout: { xs: [-10.6, 0, 10.6], half: 15.2 }, view: { fov: 12.9, elev: 41, dist: 90, aim: [-12.4, 0.3, 0], fade: [0.03, 0, 0.03, 0], yaw: 0.17, flag: 0.12, range: [0.05, 0.3], homing: true, quiet: true, spill: 0.8, nameRoom: 5.2, nameNext: 3.8, nameCap: 1.5, flagRoom: 3.9, rope: true }, plug: { rest: { at: [-6.4, 1.2, 7.4], turn: 0.42, flag: [1, 0, 0] } }, rope: { length: 29.5, anchor: [1.6, 0.34, 16.2], sag: [[-3.0, 0.4, 13.6], [-0.4, 0.4, 13.2], [1.4, 0.4, 10.4], [4.0, 0.4, 9.0], [7.6, 0.4, 9.4], [8.8, 0.4, 13], [6.4, 0.4, 16.4]] } },
  tall: { layout: { xs: [-10.6, 0, 10.6], half: 15.2 }, view: { fov: 12.9, elev: 41, dist: 90, aim: [-6.2, 0.3, 0], fade: [0.03, 0, 0.03, 0], yaw: 0.17, flag: 0.12, range: [0.05, 0.3], homing: true, quiet: true, spill: 0.8, nameRoom: 5.2, nameNext: 3.8, nameCap: 1.5, flagRoom: 3.9, rope: true }, plug: { rest: { at: [-6.4, 1.2, 7.4], turn: 0.42, flag: [1, 0, 0] } }, rope: { length: 28.5, anchor: [5.0, 0.34, 14.4], sag: [[-3.0, 0.4, 13.4], [-0.8, 0.4, 13.0], [0.8, 0.4, 10.2], [3.4, 0.4, 9.0], [8.0, 0.4, 8.8], [10.4, 0.4, 11.2], [8.4, 0.4, 13.2]] } },
};
// Looking at casings: the strip on the left, room for a phone on the right.
export const SHOW = {
  wide: { ...CASING.wide, fov: 16.6, dist: 120, elev: 37, aim: [9.8, 4.6, 0], fade: [0, 0, 0, 0], yaw: 0.16, range: [-0.3, 0.5], cordOff: [21, -5, 60, -5] },
  tall: CASING.tall,
};
