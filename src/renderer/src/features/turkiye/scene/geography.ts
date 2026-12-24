// The shape of the country and the lie of its land, in longitude and latitude.
// A miniature, not a survey: coasts are rounded and mountains stand taller.

export type Point = [number, number];

const LON = 35.05;
const LAT = 38.55;
const SCALE_X = 0.485;
const SCALE_Y = 0.72;

/** Board x and z of a place. */
export const project = ([lon, lat]: Point): Point => [
  (lon - LON) * SCALE_X,
  -(lat - LAT) * SCALE_Y,
];

const ANATOLIA: Point[] = [[29.22, 41.2], [30.2, 41.12], [31.4, 41.3], [32.3, 41.73], [33.3, 42], [34.3, 41.96], [35, 42.1], [35.3, 41.9], [35.5, 41.65], [36.05, 41.7], [36.35, 41.35], [36.9, 41.3], [37.9, 41.05], [38.4, 40.95], [39.7, 41.05], [40.5, 41.1], [41.5, 41.5], [42.5, 41.5], [43.5, 41.15], [43.7, 40.6], [43.7, 40.1], [44.8, 39.7], [44.4, 39.4], [44.4, 38.8], [44.3, 38], [44.6, 37.7], [44.8, 37.2], [43.8, 37.2], [42.4, 37.1], [41.2, 37.08], [40.2, 36.9], [38.8, 36.7], [37.6, 36.7], [36.75, 36.8], [36.65, 36.3], [36.25, 35.85], [35.9, 36.2], [36.2, 36.65], [35.8, 36.8], [35.5, 36.55], [34.7, 36.75], [34, 36.3], [33.6, 36.12], [32.9, 36.0], [32.3, 36.15], [31.95, 36.5], [31.3, 36.8], [30.7, 36.85], [30.5, 36.4], [30.2, 36.25], [29.6, 36.15], [29.1, 36.6], [28.5, 36.78], [28.2, 36.6], [27.4, 36.68], [28.05, 36.95], [27.3, 37.0], [27.25, 37.7], [26.9, 38.05], [26.3, 38.2], [26.45, 38.6], [27.0, 38.45], [26.8, 39], [26.75, 39.45], [26.1, 39.5], [26.2, 39.95], [27, 40.32], [27.8, 40.5], [28, 40.32], [29, 40.4], [29.0, 40.62], [29.9, 40.72], [29.3, 40.88], [29.18, 41.0]];
const THRACE: Point[] = [[26.05, 40.78], [26.6, 41.35], [26.35, 41.7], [27.3, 42.08], [28, 41.98], [28.4, 41.5], [28.94, 41.25], [28.9, 41.0], [28, 41.02], [27.4, 40.74], [26.85, 40.52], [26.25, 40.1], [26.1, 40.28], [26.7, 40.62]];

/** Cuts the corners of a closed line once. */
function rounded(points: Point[]): Point[] {
  return points.flatMap(([ax, ay], i): Point[] => {
    const [bx, by] = points[(i + 1) % points.length];
    return [
      [ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25],
      [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75],
    ];
  });
}

export const LAND: Point[][] = [ANATOLIA, THRACE].map((line) => rounded(line.map(project)));

export interface Range {
  line: Point[];
  height: number;
  width: number;
}

const range = (line: Point[], height: number, width: number): Range =>
  ({ line: line.map(project), height, width });

export const RANGES: Range[] = [
  // The Pontic chain, low in the west and steep at Kaçkar.
  range([[31.2, 40.72], [32.7, 41.1], [34.0, 41.3], [35.2, 41.0]], 0.26, 0.24),
  range([[36.6, 40.55], [38.3, 40.48], [39.6, 40.5], [40.9, 40.75], [42.1, 41.1]], 0.5, 0.27),
  // Toros around the bay of Antalya and up into the east.
  range([[29.7, 36.7], [30.1, 37.35], [31.2, 37.4], [32.3, 36.95], [33.3, 36.85], [34.3, 37.2], [35.2, 37.75], [36.3, 38.1]], 0.5, 0.25),
  range([[36.9, 38.0], [38.2, 38.3], [39.7, 38.55], [41.2, 38.4], [42.6, 37.95], [43.9, 37.65]], 0.3, 0.2),
  range([[36.4, 36.5], [36.75, 37.25]], 0.17, 0.12),
  range([[38.8, 39.5], [40.4, 39.4], [41.6, 39.55]], 0.27, 0.19),
  range([[41.4, 38.95], [42.4, 38.8]], 0.2, 0.15),
  // The low rise between Euphrates and Tigris.
  range([[39.6, 37.75], [40.0, 37.45]], 0.15, 0.2),
  // The low ridges between the Aegean valleys.
  range([[27.7, 38.35], [28.9, 38.3]], 0.17, 0.1),
  range([[28.0, 37.4], [29.1, 37.55]], 0.19, 0.11),
  range([[28.2, 39.05], [29.8, 39.2]], 0.17, 0.13),
];

export interface Peak {
  at: Point;
  height: number;
  radius: number;
}

const peak = (at: Point, height: number, radius: number): Peak =>
  ({ at: project(at), height, radius });

export const PEAKS: Peak[] = [
  peak([43.75, 39.6], 0.8, 0.36), // Ağrı
  peak([44.25, 39.42], 0.34, 0.17), // Küçük Ağrı
  peak([35.5, 38.55], 0.62, 0.32), // Erciyes
  peak([34.1, 38.05], 0.3, 0.17), // Hasan Dağı
  peak([29.25, 40.0], 0.36, 0.21), // Uludağ
  peak([42.6, 39.05], 0.36, 0.18), // Süphan
];

export interface Lake {
  at: Point;
  rx: number;
  rz: number;
  level: number;
}

export const LAKES: { van: Lake; tuz: Lake } = {
  van: { at: project([42.95, 38.5]), rx: 0.33, rz: 0.2, level: 0.27 },
  tuz: { at: project([33.4, 38.75]), rx: 0.17, rz: 0.25, level: 0.175 },
};
