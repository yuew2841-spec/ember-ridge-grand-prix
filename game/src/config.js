// config.js — every tunable number and named thing in Ember Ridge Grand Prix.
// One job: hold the constants so the other modules never hard-code a magic number.

export const GAME_TITLE = 'Ember Ridge Grand Prix';
export const TRACK_NAME = 'Ember Ridge Circuit';
export const LAP_COUNT = 3;

// World size in pixels. The track lives inside this rectangle.
export const WORLD_WIDTH = 2600;
export const WORLD_HEIGHT = 1750;

// Road half-width in pixels (the drivable asphalt, edge to edge, is 2x this).
export const ROAD_HALF_WIDTH = 58;

// Car body size in pixels (length x width). All cars share the footprint;
// silhouettes differ by nose, spoiler and roof shapes in render.js.
export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;

// Physics tuning (world pixels, seconds).
export const PHYSICS = {
  engineAccel: 520,      // px/s^2 at full throttle on asphalt
  brakeAccel: 900,       // px/s^2 while braking
  reverseAccel: 260,     // px/s^2 while reversing
  maxForwardSpeed: 640,  // px/s, before car / boost modifiers
  maxReverseSpeed: 180,  // px/s
  drag: 0.35,            // 1/s, air drag on forward speed
  grip: 9.0,             // 1/s, how fast sideways slide dies on asphalt
  driftGrip: 1.6,        // 1/s, sideways slide while the handbrake is held
  steerRate: 2.6,        // rad/s of yaw per unit steer at reference speed
  steerSpeedFalloff: 380,// px/s, steering authority fades above this speed
  grassGrip: 6.0,        // 1/s, slide dies slower on grass
  grassMaxSpeed: 260,    // px/s, grass caps your speed hard
  grassAccelFactor: 0.45,// throttle is this weak on grass
  boostAccel: 900,       // px/s^2 extra while on a boost pad
  boostMaxSpeed: 820,    // px/s, boost pads let you run past the normal cap
  wallBounce: 0.35,      // sideways speed kept after a wall scrape
};

// Boost pads sit on straights: distance along the track centreline (px)
// and the length of the pad (px). Drawn as chevrons in track.js.
export const BOOST_PADS = [
  { dist: 1750, length: 170 },
  { dist: 4300, length: 170 },
];

// The centreline control points of Ember Ridge Circuit, in world pixels.
// The loop runs clockwise and starts on the long bottom straight, so the
// grid and the start line sit on flat-out road: a fast right kink, a
// downhill S-bend, a tight hairpin, then a sweeping return to the straight.
export const TRACK_CONTROL_POINTS = [
  { x: 900,  y: 1415 },
  { x: 1450, y: 1360 },
  { x: 1980, y: 1260 },
  { x: 2300, y: 1020 },
  { x: 2330, y: 660 },
  { x: 2020, y: 470 },
  { x: 1680, y: 600 },
  { x: 1380, y: 430 },
  { x: 1020, y: 470 },
  { x: 760,  y: 760 },
  { x: 560,  y: 1060 },
  { x: 380,  y: 1180 },
  { x: 420,  y: 1390 },
];

// How many samples per spline segment when the track is baked.
export const TRACK_SAMPLES_PER_SEGMENT = 26;

// The three cars the player can pick on the menu, plus the AI field.
// topSpeed / accel / grip are multipliers on the base physics above.
export const PLAYER_CARS = [
  {
    id: 'comet', name: 'Comet S', team: 'Ridge Works',
    color: '#e8442e', accent: '#ffd23e', number: 7,
    topSpeed: 1.0, accel: 1.0, grip: 1.0,
    blurb: 'Balanced all-rounder. Forgiving in the hairpin.',
    nose: 'wedge', spoiler: 'low',
  },
  {
    id: 'falcon', name: 'Falcon GT', team: 'Falcon Racing',
    color: '#2e7de8', accent: '#ffffff', number: 12,
    topSpeed: 1.09, accel: 0.94, grip: 0.92,
    blurb: 'Fastest on the straight. Twitchy in the S-bends.',
    nose: 'long', spoiler: 'high',
  },
  {
    id: 'badger', name: 'Badger R', team: 'Badger Motorsport',
    color: '#2fae5f', accent: '#12351f', number: 23,
    topSpeed: 0.94, accel: 1.08, grip: 1.12,
    blurb: 'Grips like glue. Slowest top speed, quickest out of corners.',
    nose: 'square', spoiler: 'wide',
  },
];

// The AI field: five rivals, each with a distinct colour, silhouette and
// driving style. skill moves their cornering speed; aggression moves how
// far off the racing line they will wander to overtake.
export const AI_DRIVERS = [
  { name: 'Mara Voss',  team: 'Voss Racing',   color: '#f2a007', accent: '#7a4d00', number: 3,  topSpeed: 1.0,  accel: 1.0,  grip: 1.0,  skill: 0.97, aggression: 0.6, nose: 'wedge',  spoiler: 'low' },
  { name: 'Kenji Sato', team: 'Sato Works',    color: '#8e44ad', accent: '#ffffff', number: 18, topSpeed: 1.03, accel: 0.98, grip: 0.97, skill: 0.95, aggression: 0.8, nose: 'long',   spoiler: 'high' },
  { name: 'Lena Falk',  team: 'Falk Racing',   color: '#e86aa8', accent: '#5c1030', number: 27, topSpeed: 0.97, accel: 1.03, grip: 1.02, skill: 0.93, aggression: 0.5, nose: 'square', spoiler: 'wide' },
  { name: 'Omar Haddad',team: 'Haddad Motors', color: '#17a2b8', accent: '#083b44', number: 44, topSpeed: 0.99, accel: 0.99, grip: 0.99, skill: 0.9,  aggression: 0.7, nose: 'wedge',  spoiler: 'high' },
  { name: 'Tomas Reed', team: 'Reed Racing',   color: '#f5f0e6', accent: '#c0392b', number: 51, topSpeed: 0.95, accel: 1.0,  grip: 1.05, skill: 0.88, aggression: 0.4, nose: 'square', spoiler: 'low' },
];

// Colours for the world and the interface.
export const COLORS = {
  grassLight: '#5d9b4a',
  grassDark: '#548c41',
  asphalt: '#3d4148',
  asphaltEdge: '#2c2f36',
  curbRed: '#d23b2e',
  curbWhite: '#f2f0e6',
  lineWhite: '#e8e6da',
  boostCyan: '#29d3e8',
  boostCyanDark: '#0f7d92',
  sand: '#c9b078',
  treeDark: '#2f6b2a',
  treeLight: '#3f8a35',
  hudPanel: 'rgba(12, 16, 22, 0.72)',
  hudText: '#f5f2e8',
  hudDim: '#b8bdb0',
  hudAccent: '#ffd23e',
};
