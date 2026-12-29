// What the dictionary beside your book stands on (lexicon.ts): a desk of its own, with its own scene, camera and paper; the
// light, changed over while it is at work; and a still picture of your book, laid over it while only the dictionary moves.

import * as THREE from "three";

import { SHELF_SCALE } from "./book3d.ts";
import { lightUniforms } from "./bookmats.ts";
import type { Lexicon } from "./lexicon.ts";
import type { App } from "./main.ts";
import { reliefOf } from "./paper.ts";
import { PaperMaps } from "./papermaps.ts";
import { DEG } from "./reader-common.ts";
import { Shelf, SHELF_Z } from "./shelf.ts";

// ------------------------------------------------------------------ the light, changed over
type Values = Record<string, unknown>;
const shared = lightUniforms as Record<string, THREE.IUniform<unknown>>;

/** A value of its own; a texture stays the one it is. */
function copy(v: unknown) {
  if (!v || typeof v !== "object" || v instanceof THREE.Texture) return v;
  return "clone" in v && typeof v.clone === "function" ? (v.clone() as unknown) : v;
}

/** The light both books lie in is kept in one set of values (bookmats.ts). The dictionary's own are put there while it works. */
export class Light {
  in = false;
  private own: Values;

  constructor() {
    this.own = Object.fromEntries(Object.entries(shared).map(([k, u]) => [k, copy(u.value)]));
    this.own.shadeP0 = this.own.flameP0; // (the same two, as there)
    this.own.shadeP1 = this.own.flameP1;
  }

  private swap() {
    const { own } = this;
    for (const k in own) [shared[k].value, own[k]] = [own[k], shared[k].value];
  }

  /** Do something in the dictionary's light. */
  within<T>(work: () => T): T {
    if (this.in) return work();
    this.in = true;
    this.swap();
    shared.dusk.value = this.own.dusk; // (that is the room's: lighting.ts)
    try {
      return work();
    } finally {
      this.swap();
      this.in = false;
    }
  }
}

// ------------------------------------------------------------------ your book, lying still
const VERT =
  "varying vec2 at;\nvoid main() {\n  at = 0.5 + 0.5 * position.xy;\n  gl_Position = vec4(position.xy, -1.0, 1.0);\n}";
const LAID_OVER = {
  transparent: true,
  premultipliedAlpha: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  depthTest: false,
  depthWrite: false,
} as const;

/**
 * While the dictionary is leafed through, your book lies there as it is: it is drawn once, that picture is kept, dot for dot,
 * and laid over the dictionary again. Where it hides the dictionary, that needn't be drawn either: this part goes first, in
 * front of everything; the book's shade and its edges come after.
 */
export class Still {
  fresh = false;
  readonly cam = new THREE.Camera();
  readonly solid: THREE.Scene;
  readonly rest: THREE.Scene;
  private map: THREE.IUniform<THREE.FramebufferTexture | null> = { value: null };
  private share = { value: 1 };
  private going: THREE.Scene;

  constructor() {
    const part = (test: string) =>
      `uniform sampler2D map;\nvarying vec2 at;\nvoid main() {\n  vec4 c = texture2D(map, at);\n  if (c.a ${test} 0.998) discard;\n  gl_FragColor = c;\n}`;
    this.solid = this.scene(part("<"), {
      blending: THREE.NoBlending,
      depthFunc: THREE.AlwaysDepth,
    });
    this.rest = this.scene(part(">="), LAID_OVER);
    this.going = this.scene(
      "uniform sampler2D map;\nuniform float k;\nvarying vec2 at;\nvoid main() { gl_FragColor = vec4(texture2D(map, at).rgb * k, k); }",
      LAID_OVER,
    );
  }

  private scene(fragmentShader: string, how: THREE.ShaderMaterialParameters) {
    const uniforms = { map: this.map, k: this.share };
    const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, ...how });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    return new THREE.Scene().add(quad);
  }

  /** What was on the canvas (the shelf), as much of it as is left. */
  fade(renderer: THREE.WebGLRenderer, k: number) {
    this.share.value = k;
    renderer.render(this.going, this.cam);
  }

  /** What is on the canvas now. */
  take(renderer: THREE.WebGLRenderer) {
    const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2());
    let t = this.map.value;
    if (!t || t.image.width !== x || t.image.height !== y) {
      this.drop();
      t = this.map.value = new THREE.FramebufferTexture(x, y);
      t.minFilter = t.magFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
    }
    renderer.copyFramebufferToTexture(t);
    this.fresh = true;
  }

  drop() {
    this.map.value?.dispose();
    this.map.value = null;
    this.fresh = false;
  }
}

// ------------------------------------------------------------------ a desk of its own
/** A part of the screen (px) */
export type Part = { x: number; y: number; w: number; h: number };
/** What the dictionary's reader takes for the app: all that is the app's, but another window on it, and nobody else about. */
export type Desk = App & {
  part: Part;
  /** Another part of the screen */
  frame(at: Part): void;
};

const over = (it: object, own: object): unknown =>
  Object.create(
    it,
    Object.fromEntries(Object.entries(own).map(([k, value]) => [k, { value, writable: true }])),
  );

/** The app's bars and messages: over your book they are your book's, but messages and the menu beside words come through. */
function barsOf(app: App, lexicon: Lexicon, part: Part) {
  const { ui } = app;
  const no = () => {};
  const alone = (work: () => void) => () => void (lexicon.alone && work());
  const own: Record<string | symbol, unknown> = {
    toast: ui.toast.bind(ui),
    pokeChrome: alone(() => ui.pokeChrome()),
    restChrome: alone(() => ui.restChrome()),
    toggleChrome: alone(() => ui.toggleChrome()),
    showPicked: () => ui.showPicked(lexicon.reader),
    hidePicked: () => ui.hidePicked(),
    placePicked: () => ui.placePicked(),
    copyPicked: () => ui.copyPicked(),
    showCovered: (word: string | null, x = 0, y = 0) =>
      ui.showCovered(word, x + part.x, y + part.y),
  };
  return new Proxy(own, { get: (its, k) => its[k] ?? no });
}

export function deskOf(app: App, lexicon: Lexicon): Desk {
  const no = () => {};
  const part: Part = { x: 0, y: 0, w: 100, h: 100 };
  const camera = new THREE.PerspectiveCamera(app.camera.fov, 1, 1, 1200);
  const cameraBase = new THREE.Vector3(0, 0, 54);
  const paper = new PaperMaps(app.renderer, {
    aniso: app.maxAniso,
    changed: () => app.invalidate(),
    relief: reliefOf,
  });
  const desk = over(app, {
    part,
    camera,
    cameraBase,
    scene: new THREE.Scene(),
    ui: barsOf(app, lexicon, part),
    shared: { paper, edges: app.shared.edges },
    stage: { strength: 0, stale: false },
    magnifier: { enabled: false },
    peek: null,
    livingWear: false,
    onReaderClosed: null,
    clearPeek: no,
    toggleMagnifier: no,
    // (nothing about your book has changed: Still)
    invalidate: () => (app.dirty = Math.max(app.dirty, 2)),
    /** The camera goes with its zoom and pan (as App.aim does with the other). */
    aim() {
      const { zoom, pan } = lexicon.reader;
      const x = cameraBase.x + pan.x;
      const y = cameraBase.y + pan.y;
      if (camera.zoom === zoom && camera.position.x === x && camera.position.y === y) return false;
      camera.zoom = zoom;
      camera.position.set(x, y, cameraBase.z);
      camera.updateProjectionMatrix();
      return true;
    },
    /** How far off the camera stands is as App.resize has it. */
    frame(at: Part) {
      Object.assign(part, at);
      camera.aspect = part.w / part.h;
      const tan = Math.tan((camera.fov * DEG) / 2);
      const dist = Math.max(
        (24.3 * SHELF_SCALE) / (0.64 * 2 * tan),
        (camera.aspect < 0.8 ? 27 : 34) / (2 * tan * camera.aspect),
      );
      cameraBase.set(0, 0, SHELF_Z + dist);
      camera.zoom = 0;
      desk.aim();
    },
  }) as Desk;
  Object.defineProperties(desk, {
    width: { get: () => part.w },
    height: { get: () => part.h },
    penSeen: { get: () => app.penSeen, set: (v: boolean) => (app.penSeen = v) },
  });
  // (what binds a book is the shelf's; there is none here)
  desk.shelf = over(Shelf.prototype, {
    app: desk,
    group: new THREE.Group(),
    entries: [],
    selected: 0,
    openGap: 0,
    openGapWidth: 0,
    hiddenEntry: null,
    syncMarkers: no,
    clearMarkers: no,
  }) as Shelf;
  return desk;
}
