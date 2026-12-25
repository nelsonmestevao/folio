// One leaf of the open book: its two printed sides, lying on a stack or in the air (airleaf.ts draws it, bookmats.ts
// is its paper). The reader keeps a few and hands them out to whichever leaves can be seen.

import type * as THREE from "three";

import { LeafMesh } from "./airleaf.ts";
import type { Rest } from "./airleaf.ts";
import { blankWhite, clearInk, leafUniforms, makePageMaterial } from "./bookmats.ts";
import type { LeafUniforms } from "./bookmats.ts";
import type { PaperMaps } from "./papermaps.ts";
import type { Box } from "./typed.ts";
import { BEND_FULL, CLEAN } from "./years.ts";
import type { LeafPast } from "./years.ts";

/** How far off a sheet was laid (−1 … 1, mostly little): the same for a leaf every time. */
function off(k: number, n: number) {
  const r = (m: number) => {
    let h = Math.imul((k + 1) * 31 + m, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
  };
  return r(2 * n) + r(2 * n + 1) - 1;
}

export class Leaf extends LeafMesh {
  // (`declare`, as in LeafMesh)
  declare u: LeafUniforms;
  declare paper: PaperMaps;
  declare past: LeafPast | null;
  declare k: number | null;
  declare side: number;
  declare key: string;

  constructor(paper: PaperMaps) {
    const u = leafUniforms();
    super(makePageMaterial(paper, u), makePageMaterial(paper, u, true));
    this.u = u;
    this.paper = paper;
    this.past = null; // what years and hands left on it (years.ts), if anything
    this.k = null; // which leaf of the book (leaves.ts says which pages those are); −1: what is pasted inside the front board
    this.side = 0; // lying on the right (0) or the left (1); −1 in the air
    this.key = ""; // how it lies now (so it's laid down again only when the stack under it changes)
  }

  get resting() {
    return this.side >= 0;
  }

  /** Its place on the paper roll, so no two sheets look alike. */
  become(k: number) {
    this.k = k;
    this.key = "";
    this.u.paperSeed.value.set((k * 0.6180339) % 1, (k * 0.4142136 + 0.37) % 1);
    this.u.laid2.value.set(off(k, 1), off(k, 2), off(k, 3));
    this.u.hairSide.value = k % 2; // (hair faces hair, flesh faces flesh)
  }

  setPages(
    front: THREE.Texture | null | undefined,
    back: THREE.Texture | null | undefined,
    inkFront: THREE.Texture | null | undefined,
    inkBack: THREE.Texture | null | undefined,
  ) {
    const { u } = this;
    u.mapFront.value = front || blankWhite;
    u.mapBack.value = back || blankWhite;
    u.inkFront.value = inkFront || clearInk;
    u.inkBack.value = inkBack || clearInk;
  }

  /** Where post-its lie on its two sides (typed.ts). */
  setNotes(front: Box[], back: Box[]) {
    const { notesFront, notesBack } = this.u;
    for (const [to, boxes] of [
      [notesFront.value, front],
      [notesBack.value, back],
    ] as const)
      to.forEach((at, i) => {
        const b = boxes[i];
        if (b) at.set(b.x0, 1 - b.y1, b.x1, 1 - b.y0);
        else at.set(0, 0, 0, 0);
      });
  }

  /** What years and hands left on it; null: nothing, and it only waves a little (`cockle`: how much). */
  setPast(past: LeafPast | null, cockle = 0) {
    const { u } = this;
    const s = u.paperSeed.value;
    this.past = past;
    u.tStain.value = past ? past.stain.texture : CLEAN;
    u.tBend.value = past ? past.bend.texture : this.paper.cockle.texture;
    if (past) u.bendAt.value.set(1 / past.W, 1 / past.H, 0, 0);
    else u.bendAt.value.set(1 / 19, 1 / 19, s.y, s.x);
    u.bendK.value = past ? BEND_FULL : 0.72 * cockle;
  }

  /** Lie on a side of the block. */
  rest(rest: Rest, sd: number, H: number) {
    const key = `${rest.key}|${sd}`;
    if (key === this.key) return;
    this.key = key;
    this.side = sd;
    this.u.side.value = sd;
    this.mesh.renderOrder = 0;
    this.lie(rest, sd, H);
  }

  /** Lie on the board itself, pasted down over all of it that the cloth leaves free: H high, `over` wider than a page. */
  stick(rest: Rest, sd: number, H: number, over: number) {
    if (rest.key === this.key) return;
    this.key = rest.key;
    this.side = sd;
    this.u.side.value = sd;
    this.mesh.renderOrder = 0;
    this.paste(rest, sd, H, over);
  }

  /** In the air: `chart` its place among the leaves in the air (0 nearest the right-hand side), `order` when it's drawn. */
  fly(chart: number, order: number) {
    this.key = "";
    this.side = -1;
    this.u.chart.value = 2 + 2 * chart;
    this.mesh.renderOrder = 1 + order;
  }
}
