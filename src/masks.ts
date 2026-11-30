/**
 * Hand-drawn top-down silhouettes, traced as control points instead of analytic curves.
 *
 * All coordinates live in body space so the renderer can keep its spine bending,
 * banking and life-stage morphs:
 *   u — distance along the spine from the snout tip, as a fraction of length (0…1)
 *   v — distance across the spine, as a fraction of length (0…~0.2)
 *
 * Polygons are authored for one side (v ≥ 0) and mirrored by the sign of the query.
 * `lower` scales v on the other side, which is how a tail's two lobes get different
 * reaches in a top-down drawing.
 *
 * Fins are traced as swept wings: the leading edge leaves the body almost tangent and
 * only gains span as it runs aft, so the fin grows out of the flank instead of
 * ballooning beside it. Every tip ends in a sharp vertex, never a dome.
 */
export interface MaskPoly {
  pts: [number, number][];
  /** v multiplier for the mirrored side. 1 = symmetric. */
  lower?: number;
}

export interface MaskSpec {
  /** Half-width samples at u = 0, 1/40 … 1 (41 values), as a fraction of length. */
  body: number[];
  pectoral: MaskPoly;
  pelvic: MaskPoly;
  caudal: MaskPoly;
}

/**
 * Cephalofoils, traced separately from the bodies. These are the only traced shapes
 * that beat the analytic code at the chart's cell size: the parametric version draws
 * a rectangular bar, while a real wing tapers and sweeps back at the tips.
 */
export const HEADS: Partial<Record<string, MaskPoly>> = {
  hammerhead: {
    pts: [
      [0.000, 0.000], [0.002, 0.022], [0.006, 0.048], [0.011, 0.074],
      [0.017, 0.100], [0.025, 0.124], [0.035, 0.140], [0.047, 0.149],
      [0.060, 0.150], [0.072, 0.144], [0.080, 0.130], [0.083, 0.110],
      [0.080, 0.088], [0.071, 0.066], [0.057, 0.047], [0.039, 0.033],
      [0.021, 0.023],
    ],
  },
};

export const MASKS: Partial<Record<string, MaskSpec>> = {
  // Great white: conical snout, deepest just ahead of the first dorsal, long taper
  // to a narrow peduncle. Pectorals sweep aft to a falcate tip.
  classic: {
    body: [
      0.004, 0.018, 0.030, 0.041, 0.050, 0.058, 0.064, 0.069, 0.074, 0.078,
      0.081, 0.084, 0.086, 0.087, 0.087, 0.086, 0.085, 0.083, 0.081, 0.079,
      0.077, 0.074, 0.071, 0.068, 0.064, 0.060, 0.056, 0.052, 0.048, 0.044,
      0.040, 0.036, 0.031, 0.025, 0.020, 0.016, 0.013, 0.011, 0.010, 0.009,
      0.009,
    ],
    pectoral: {
      pts: [
        [0.170, 0.080], [0.260, 0.084], [0.350, 0.090], [0.430, 0.100],
        [0.500, 0.114], [0.560, 0.134], [0.610, 0.150], [0.635, 0.132],
        [0.615, 0.112], [0.565, 0.097], [0.500, 0.087], [0.420, 0.082],
        [0.330, 0.079], [0.240, 0.078],
      ],
    },
    pelvic: {
      pts: [
        [0.570, 0.066], [0.600, 0.075], [0.650, 0.082], [0.690, 0.078],
        [0.665, 0.060], [0.615, 0.054],
      ],
    },
    caudal: {
      pts: [
        [0.790, 0.016], [0.830, 0.030], [0.870, 0.048], [0.910, 0.070],
        [0.950, 0.096], [0.985, 0.118], [1.000, 0.102], [0.985, 0.080],
        [0.960, 0.060], [0.935, 0.042], [0.905, 0.027], [0.865, 0.016],
        [0.825, 0.012],
      ],
      lower: 0.62,
    },
  },

  // Hammerhead: slim neck behind the cephalofoil, then the body swells to its
  // deepest point a third of the way back. The wing is traced as one wide bar
  // whose tips sweep back and taper to points.
  hammerhead: {
    body: [
      0.018, 0.030, 0.038, 0.043, 0.046, 0.048, 0.051, 0.055, 0.059, 0.063,
      0.067, 0.071, 0.074, 0.077, 0.079, 0.080, 0.080, 0.079, 0.078, 0.076,
      0.074, 0.071, 0.068, 0.064, 0.060, 0.056, 0.052, 0.048, 0.044, 0.040,
      0.036, 0.032, 0.028, 0.024, 0.020, 0.017, 0.015, 0.013, 0.012, 0.011,
      0.011,
    ],
    pectoral: {
      pts: [
        [0.170, 0.078], [0.250, 0.083], [0.330, 0.089], [0.400, 0.099],
        [0.460, 0.113], [0.510, 0.130], [0.555, 0.143], [0.578, 0.126],
        [0.558, 0.107], [0.505, 0.094], [0.440, 0.086], [0.365, 0.081],
        [0.290, 0.078], [0.225, 0.076],
      ],
    },
    pelvic: {
      pts: [
        [0.560, 0.062], [0.590, 0.071], [0.630, 0.078], [0.670, 0.074],
        [0.645, 0.056], [0.600, 0.051],
      ],
    },
    caudal: {
      pts: [
        [0.790, 0.020], [0.830, 0.048], [0.870, 0.080], [0.910, 0.108],
        [0.950, 0.130], [0.990, 0.142], [1.000, 0.120], [0.980, 0.092],
        [0.955, 0.066], [0.930, 0.044], [0.900, 0.026], [0.860, 0.015],
        [0.820, 0.012],
      ],
      lower: 0.66,
    },
  },

  // Thresher: a compact body over the front half, then the peduncle thins to a
  // wire. The upper caudal blade is enormous and thin, the lower one almost nothing.
  thresher: {
    body: [
      0.006, 0.022, 0.036, 0.047, 0.056, 0.063, 0.068, 0.071, 0.073, 0.074,
      0.074, 0.073, 0.072, 0.070, 0.067, 0.064, 0.060, 0.056, 0.052, 0.047,
      0.042, 0.037, 0.032, 0.028, 0.024, 0.021, 0.018, 0.016, 0.014, 0.013,
      0.012, 0.011, 0.010, 0.010, 0.009, 0.009, 0.008, 0.008, 0.008, 0.007,
      0.007,
    ],
    pectoral: {
      pts: [
        [0.120, 0.066], [0.190, 0.072], [0.260, 0.080], [0.330, 0.092],
        [0.395, 0.110], [0.445, 0.134], [0.485, 0.152], [0.508, 0.134],
        [0.490, 0.114], [0.440, 0.099], [0.380, 0.089], [0.310, 0.082],
        [0.240, 0.077], [0.180, 0.071],
      ],
    },
    pelvic: {
      pts: [
        [0.370, 0.043], [0.400, 0.052], [0.430, 0.056], [0.450, 0.050],
        [0.430, 0.037], [0.390, 0.035],
      ],
    },
    caudal: {
      pts: [
        [0.720, 0.012], [0.770, 0.020], [0.820, 0.036], [0.870, 0.062],
        [0.910, 0.092], [0.945, 0.125], [0.975, 0.155], [1.000, 0.180],
        [1.000, 0.150], [0.985, 0.118], [0.965, 0.086], [0.940, 0.058],
        [0.905, 0.036], [0.865, 0.022], [0.820, 0.014], [0.770, 0.010],
      ],
      lower: 0.20,
    },
  },
};

/**
 * Closed Catmull-Rom through the traced control points. Hand-traced outlines are
 * sparse by nature; without this every vertex shows up as a straight run of cells.
 */
function smoothClosed(pts: [number, number][], per = 7): [number, number][] {
  const n = pts.length;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const spline = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([spline(p0[0], p1[0], p2[0], p3[0]), spline(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

/** Densify every traced polygon once, before anything samples it. */
for (const spec of Object.values(MASKS)) {
  if (!spec) continue;
  for (const poly of [spec.pectoral, spec.pelvic, spec.caudal]) poly.pts = smoothClosed(poly.pts);
}
for (const wing of Object.values(HEADS)) {
  if (wing) wing.pts = smoothClosed(wing.pts);
}

/** Linear sample of the body's half-width profile. */
export function bodyHalfWidth(spec: MaskSpec, s: number): number {
  const last = spec.body.length - 1;
  const x = Math.max(0, Math.min(1, s)) * last;
  const i = Math.min(last - 1, Math.floor(x));
  const t = x - i;
  return spec.body[i] * (1 - t) + spec.body[i + 1] * t;
}

/** Even-odd point-in-polygon for a hand-traced outline. */
export function inPoly(pts: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
