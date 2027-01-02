/**
 * Soaring birds from below, as field guides show them: the cut of the wing, the fingers at its tip, the tail and the pattern
 * of the underside. Wing and tail proportions follow the published spans and lengths of each.
 */
import type { FaunaRecord } from '../../../nature/types';
import { INK, dark, light, mix, type P, type Pen, type Pt } from './pen';

interface Underside {
  /** Half the span, and the depth of the wing at the elbow, on the 400 x 300 sheet. */
  reach: number;
  chord: number;
  /** How far the wrist is carried forward of the shoulder, and the tip swept back of it. */
  wrist: number;
  sweep: number;
  fingers: number;
  fingerLen: number;
  head: [number, number];
  tail: { len: number; root: number; tip: number; shape: 'fan' | 'round' | 'wedge' | 'square' };
  lining: (r: FaunaRecord) => string;
  flight: (r: FaunaRecord) => string;
  body: (r: FaunaRecord) => string;
  tailColor: (r: FaunaRecord) => string;
  headColor: (r: FaunaRecord) => string;
  billColor?: string;
  /** Marks on the wings and tail, and on the body, which lies over them. */
  spread?: (pen: Pen, r: FaunaRecord, at: Shape) => void;
  marks?: (pen: Pen, r: FaunaRecord, at: Shape) => void;
}

interface Shape {
  wings: Pt[][];
  trailing: Pt[][];
  body: Pt[];
  tail: Pt[];
  tailTop: number;
  tailEnd: number;
}

const MID = 200;
const SHOULDER = 112;
const pale = (r: FaunaRecord) => light(r.colors.second, 0.3);

const UNDERSIDES: Record<string, Underside> = {
  broad_winged_hawk: {
    reach: 158, chord: 66, wrist: 14, sweep: 2, fingers: 4, fingerLen: 24, head: [13, 20],
    tail: { len: 62, root: 15, tip: 34, shape: 'fan' },
    lining: pale, flight: (r) => light(r.colors.second, 0.45), body: pale, tailColor: () => '#2f2824', headColor: (r) => r.colors.main,
    spread: (pen, _r, at) => {
      edge(pen, at, '#2b2421', 7);
      bands(pen, at, [0.14, 0.55, 0.98], [3, 11, 3], '#f1ebdd');
    },
    marks: (pen, r, at) => bars(pen, at.body, 112, 190, r.colors.accent, 0.75),
  },
  red_tailed_hawk: {
    reach: 166, chord: 70, wrist: 12, sweep: 6, fingers: 5, fingerLen: 28, head: [14, 21],
    tail: { len: 64, root: 16, tip: 40, shape: 'fan' },
    lining: pale, flight: (r) => light(r.colors.second, 0.35), body: pale, tailColor: (r) => light(r.colors.accent, 0.35), headColor: (r) => r.colors.main,
    spread: (pen, r, at) => {
      edge(pen, at, '#4b3a2e', 4);
      bands(pen, at, [0.9], [4], dark(r.colors.accent, 0.35));
      // The front of the inner wing looks dark from beneath.
      at.wings.forEach((w, i) => pen.clip(w, () => {
        const s = i ? 1 : -1;
        pen.ink(pen.curve([[MID + s * 20, 108], [MID + s * 46, 104], [MID + s * 76, 98]]), 13, dark(r.colors.main, 0.2), 0.85);
      }));
    },
    marks: (pen, r, at) => {
      // Streaks gather into a band across the belly.
      pen.clip(at.body, () => {
        for (let i = 0; i < 26; i++) {
          const x = MID + pen.jit(18);
          const y = 158 + pen.jit(12);
          pen.ink([[x, y - 6], [x, y], [x + pen.jit(1), y + 6]], 2.6, dark(r.colors.main, 0.2), 0.8);
        }
      });
    },
  },
  bald_eagle: {
    reach: 184, chord: 60, wrist: 5, sweep: 4, fingers: 6, fingerLen: 34, head: [17, 34],
    tail: { len: 54, root: 18, tip: 31, shape: 'round' },
    lining: (r) => r.colors.main, flight: (r) => light(r.colors.main, 0.14), body: (r) => r.colors.main, tailColor: () => '#f1eee6', headColor: () => '#f1eee6', billColor: '#dcae30',
  },
  turkey_vulture: {
    reach: 180, chord: 62, wrist: 12, sweep: 10, fingers: 6, fingerLen: 36, head: [8, 14],
    tail: { len: 78, root: 15, tip: 22, shape: 'round' },
    lining: (r) => dark(r.colors.main, 0.25), flight: (r) => light(r.colors.second, 0.15), body: (r) => dark(r.colors.main, 0.25), tailColor: (r) => mix(r.colors.second, r.colors.main, 0.3), headColor: (r) => r.colors.accent, billColor: '#e9e2d2',
  },
  common_raven: {
    reach: 164, chord: 58, wrist: 18, sweep: 14, fingers: 5, fingerLen: 32, head: [14, 30],
    tail: { len: 82, root: 13, tip: 27, shape: 'wedge' },
    lining: (r) => r.colors.main, flight: (r) => light(r.colors.main, 0.14), body: (r) => r.colors.main, tailColor: (r) => r.colors.main, headColor: (r) => r.colors.main, billColor: '#1b1a1c',
  },
  american_crow: {
    reach: 146, chord: 58, wrist: 12, sweep: 8, fingers: 5, fingerLen: 24, head: [12, 22],
    tail: { len: 58, root: 13, tip: 26, shape: 'square' },
    lining: (r) => r.colors.main, flight: (r) => light(r.colors.main, 0.14), body: (r) => r.colors.main, tailColor: (r) => r.colors.main, headColor: (r) => r.colors.main, billColor: '#1b1a1c',
  },
};

/** Whether there is a drawing of this bird from below. */
export const hasUnderside = (id: string): boolean => id in UNDERSIDES;

/** A dark rim along the back of the wing and round its tip. */
function edge(pen: Pen, at: Shape, color: string, width: number): void {
  at.wings.forEach((w, i) => pen.clip(w, () => pen.ink(at.trailing[i], width * 2, color, 0.92, false)));
}

function bars(pen: Pen, body: Pt[], from: number, to: number, color: string, alpha: number): void {
  pen.clip(body, () => {
    for (let y = from; y < to; y += 8) for (let k = -2; k <= 2; k++) {
      const x = MID + k * 9 + ((y / 8) % 2) * 4;
      pen.ink(pen.curve([[x - 4, y - 2], [x, y + 2], [x + 4, y - 2]]), 3.4, color, alpha * (y < 150 ? 1 : 0.6));
    }
  });
}

function bands(pen: Pen, at: Shape, where: number[], widths: number[], color: string): void {
  pen.clip(at.tail, () => where.forEach((t, i) => {
    const y = at.tailTop + (at.tailEnd - at.tailTop) * t;
    pen.ink(pen.curve([[MID - 46, y - 5], [MID - 23, y - 1], [MID, y], [MID + 23, y - 1], [MID + 46, y - 5]]), widths[i], color, 0.96, false);
  }));
}

export function drawUnderside(pen: Pen, r: FaunaRecord): void {
  const u = UNDERSIDES[r.id];
  const wings: Pt[][] = [];
  const trailing: Pt[][] = [];
  const half = (s: 1 | -1) => {
    const X = (k: number) => MID + s * k;
    const hand = u.reach - u.fingerLen;
    const tipY = SHOULDER - u.wrist + u.sweep;
    // The fingers first, so that the hand covers their roots.
    for (let i = u.fingers - 1; i >= 0; i--) {
      const t = i / Math.max(1, u.fingers - 1);
      const a = -0.16 + t * 0.95;
      const l = u.fingerLen * (1 - 0.34 * t * t) + 14;
      const [bx, by] = [hand - 12 - t * 7, tipY + 7 + t * 27];
      const wide = 4.6;
      const [c, n] = [Math.cos(a), Math.sin(a)];
      const poly = pen.curve([[X(bx - n * wide), by - c * wide], [X(bx + c * l * 0.7 + n * wide * 0.7), by + n * l * 0.7 - c * wide * 0.7], [X(bx + c * l), by + n * l], [X(bx + c * l * 0.66 - n * wide), by + n * l * 0.66 + c * wide], [X(bx - n * wide), by + c * wide]], true);
      pen.wash(poly, r.id === 'broad_winged_hawk' ? mix(u.flight(r), '#2b2421', 0.75) : dark(u.flight(r), 0.35), { edge: 0.2, glow: 0.15 });
      pen.outline(poly, 0.9);
    }
    const back: P[] = [[X(hand + 2), tipY + 30], [X(hand * 0.74), SHOULDER + u.chord * 0.72], [X(hand * 0.42), SHOULDER + u.chord], [X(28), SHOULDER + u.chord * 0.92], [X(8), SHOULDER + u.chord * 0.86]];
    const front: P[] = [[X(6), SHOULDER - 4], [X(30), SHOULDER - 7], [X(hand * 0.52), SHOULDER - u.wrist - 5], [X(hand * 0.8), SHOULDER - u.wrist], [X(hand + 4), tipY + 4]];
    const wing = pen.curve([...front, ...back], true);
    pen.wash(wing, u.flight(r), { glow: 0.2, shade: 0.12 });
    pen.detail(() => pen.clip(wing, () => {
      // The quills, fanned from the wrist.
      for (let i = 0; i < 17; i++) {
        const k = 22 + (i / 16) * (hand - 24);
        pen.ink([[X(k * 0.92 + 4), SHOULDER + 8], [X(k), SHOULDER + u.chord * 0.6], [X(k + 2 + i * 0.5), SHOULDER + u.chord + 4]], 0.9, INK, 0.24);
      }
      const lining = pen.curve([...front, [X(hand * 0.8), SHOULDER + u.chord * 0.2], [X(hand * 0.45), SHOULDER + u.chord * 0.46], [X(10), SHOULDER + u.chord * 0.5]], true);
      pen.fill(lining, u.lining(r), 0.95);
      for (let i = 0; i < 9; i++) pen.ink(pen.curve([[X(20 + i * 12), SHOULDER + u.chord * 0.36], [X(26 + i * 12), SHOULDER + u.chord * 0.42], [X(32 + i * 12), SHOULDER + u.chord * 0.35]]), 0.9, INK, 0.2);
    }));
    wings.push(wing);
    trailing.push(pen.curve([[X(hand + 6), tipY + 8], ...back]));
  };
  half(-1);
  half(1);

  const { len, root, tip, shape } = u.tail;
  const top = 196;
  const end = top + len;
  const corner = shape === 'wedge' ? end - 24 : shape === 'round' ? end - 9 : end - 4;
  const tail = pen.curve([[MID - root, top - 14, 1], [MID - tip, corner, shape === 'round' ? 0 : 1] as unknown as P, [MID - tip * 0.5, shape === 'wedge' ? end - 11 : end - 1], [MID, shape === 'square' ? end - 2 : end], [MID + tip * 0.5, shape === 'wedge' ? end - 11 : end - 1], [MID + tip, corner, shape === 'round' ? 0 : 1] as unknown as P, [MID + root, top - 14, 1]], true);
  pen.wash(tail, u.tailColor(r), { glow: 0.2 });
  const body = pen.curve([[MID - 13, 98], [MID, 92], [MID + 13, 98], [MID + 21, 126], [MID + 20, 158], [MID + 14, 190], [MID, 206], [MID - 14, 190], [MID - 20, 158], [MID - 21, 126]], true);
  const at: Shape = { wings, trailing, body, tail, tailTop: top, tailEnd: end };
  pen.detail(() => {
    pen.clip(tail, () => {
      for (let i = -3; i <= 3; i++) pen.ink([[MID + i * root * 0.28, top - 8], [MID + i * tip * 0.2, top + len * 0.5], [MID + i * tip * 0.29, end + 2]], 0.9, INK, 0.3);
    });
  });
  pen.detail(() => u.spread?.(pen, r, at));
  wings.forEach((w) => pen.outline(w, 1.2));
  pen.outline(tail, 1.2);
  pen.wash(body, u.body(r), { glow: 0.3, shade: 0.16 });
  pen.detail(() => u.marks?.(pen, r, at));
  pen.outline(body, 0.8, INK, 0.35);

  const [hw, hl] = u.head;
  const head = pen.curve([[MID - hw, 100], [MID - hw * 0.92, 98 - hl * 0.6], [MID, 98 - hl], [MID + hw * 0.92, 98 - hl * 0.6], [MID + hw, 100], [MID, 108]], true);
  const bill = pen.curve([[MID - hw * 0.34, 99 - hl * 0.9, 1], [MID, 98 - hl - hw * 0.75], [MID + hw * 0.34, 99 - hl * 0.9, 1]], true);
  pen.wash(bill, u.billColor ?? '#3d3732', { glow: 0.3 });
  pen.outline(bill, 0.9);
  pen.wash(head, u.headColor(r), { glow: 0.3 });
  pen.outline(head, 1.1);
}
