// The light the open book lies in, read off the room: the day through the window and in the room, as far as the
// reading lights leave it, and up to two of the lights themselves (the candle, and the room light that's on).
//
// What each part gives every spot of the book is worked out once for where it stands (openbook.ts, lightfield.ts); here
// it is scaled as it brightens, flickers, warms or dims. Only a lamp that has moved asks for the work again.

import * as THREE from "three";

import { lightUniforms as U } from "./bookmats.ts";
import { daylight } from "./lightfield.ts";
import type { Cone, NearLight, Rig } from "./lightfield.ts";
import type { Light, LightId } from "./lights.ts";
import { DAY, roomLight } from "./roomlight.ts";

/** One of the two lights, in the book's frame. */
type Seen = { id: LightId; l: Light; pos: THREE.Vector3; soft: number };
/** … and as it was when the book's light was worked out. */
type Lit = Seen & { power: number; cone: Cone | null };
/** What it needs of the app. */
type LitApp = { lighting: { slots?: (Light | null)[] } };

const _inv = new THREE.Matrix4();
const _v = new THREE.Vector3();

export class BookLight {
  app: LitApp;
  day: Rig;
  lit: (Lit | null)[];
  rig!: Rig; // (from the first `read` that finds a light)

  constructor(app: LitApp) {
    this.app = app;
    this.day = daylight();
    this.lit = [null, null]; // the two lights as they were worked out: { id, pos, power, soft }
  }

  /**
   * Take in the lights as they are now. `frame`: the book's, in the room. Returns the rig to work out (OpenBook.setRig)
   * when a light has come, gone or moved, else null; how bright each is this moment is set either way.
   */
  read(frame: THREE.Object3D) {
    _inv.copy(frame.matrix).invert();
    const s = _v.setFromMatrixScale(frame.matrix).x;
    const slots = (this.app.lighting.slots || [null, null]).map((l): Seen | null => {
      if (!l || !l.placed) return null;
      const pos = l.pos.clone().applyMatrix4(_inv);
      return {
        id: l.id,
        l,
        pos,
        soft: Math.min(0.5, (l.far ? l.size : l.size / pos.length()) * 1.1),
      };
    });
    let stale = false;
    // (past `!l !== !was` there is either both or neither)
    slots.forEach((l, g) => {
      const was = this.lit[g];
      if (
        !l !== !was ||
        (l && (l.id !== was!.id || l.pos.distanceTo(was!.pos) > 0.03 * was!.pos.length()))
      )
        stale = true;
    });
    if (stale) {
      this.lit = slots.map(
        (l) => l && { ...l, power: l.pos.lengthSq(), cone: l.l.cone ? this.coneOf(l.l) : null },
      );
      this.rig = {
        ...this.day,
        points: this.lit
          .map(
            (l, group) =>
              l && {
                pos: l.pos.toArray(),
                power: l.power,
                soft: l.soft,
                size: l.soft * l.pos.length(),
                group,
                cone: l.cone,
              },
          )
          .filter(Boolean) as NearLight[], // (what isn't there has just been left out)
      };
    }
    // (roomLight's strengths are for the room's own units; what is in `slots` is in `lit` by now)
    [U.flame0.value, U.flame1.value].forEach((v, g) => {
      if (slots[g])
        v.copy(roomLight.flameC.value[g]).multiplyScalar(1 / (s * s * this.lit[g]!.power));
      else v.set(0, 0, 0);
    });
    // a shade and a window's pattern are flame 1's
    const one = this.lit[1];
    if (one && one.cone) {
      U.lampDir.value.fromArray(one.cone.dir);
      U.lampCone.value.set(one.cone.out, one.cone.in);
    } else U.lampCone.value.set(-3, -2);
    U.beamOn.value = roomLight.beamOn.value;
    U.shadeK.value.z = U.beamOn.value ? 0.9 : 0.62;
    if (U.beamOn.value) {
      U.tBeam.value = roomLight.beamT.value!; // (a window is on, so Beams has set it)
      U.beamM.value.multiplyMatrices(roomLight.beamM.value, frame.matrix);
    }
    // the day in the room and at the window
    U.domeK.value.copy(roomLight.dome.value).divide(_v.fromArray(DAY.dome));
    U.keyK.value.copy(roomLight.key.value).divide(_v.fromArray(DAY.key));
    return stale ? this.rig : null;
  }

  /** The shade of a lamp that has one, in the book's frame. */
  coneOf(l: Light): Cone {
    return {
      dir: l.cone!.dir.clone().transformDirection(_inv).toArray(),
      out: l.cone!.table[0],
      in: l.cone!.table[1],
    };
  }
}
