import { expect, test } from "bun:test";

import { Gestures, type PageHit } from "./gestures.ts";

/** What the reader was asked to do, in order. */
type Asked = [what: string, ...with_: unknown[]];

/**
 * The gestures over an open book on a screen of 1000 × 800 with its spine in the middle, without the book itself: what
 * they ask the reader for is written down.
 */
function reader({ canTurn = true, linked = false } = {}) {
  const asked: Asked[] = [];
  const note =
    (what: string, answer?: unknown) =>
    (...given: unknown[]) => {
      asked.push([what, ...given]);
      return answer;
    };
  const flights: { mode: string; caught: boolean }[] = [];
  const parts = {
    active: true,
    phase: "reading",
    app: { penSeen: false, tapMs: 450, clock: 0, invalidate() {}, clearPeek() {} },
    tool: null,
    pointers: new Map(),
    gesture: null,
    drawing: null,
    picked: null,
    fan: null,
    zoomed: false,
    flights,
    hitPage(x: number): Partial<PageHit> {
      return { page: x < 500 ? 2 : 3, front: x >= 500, uvx: Math.abs(x - 500) / 400 };
    },
    armHold() {},
    dropPicked() {},
    ink: { linkedNote: () => (linked ? { page: 3 } : null) },
    finishTyping: () => false,
    noteUnder: () => null,
    across: () => false,
    startDrag(...given: unknown[]) {
      asked.push(["startDrag", ...given]);
      if (canTurn) flights.push({ mode: "drag", caught: false });
      return canTurn;
    },
    updateDrag: note("updateDrag"),
    releaseDrag: note("releaseDrag"),
    tapDrag: note("tapDrag"),
    tap: note("tap"),
  };
  // (only what the gestures below touch is there)
  const gestures = Object.assign(Object.create(Gestures.prototype), parts) as Gestures;
  const finger = (type: string, x: number, y: number, timeStamp: number) =>
    ({
      type,
      pointerId: 1,
      pointerType: "touch",
      clientX: x,
      clientY: y,
      timeStamp,
    }) as PointerEvent;
  return {
    asked,
    down: (x: number, y: number, t: number) => gestures.pointerDown(finger("pointerdown", x, y, t)),
    move: (x: number, y: number, t: number) => gestures.pointerMove(finger("pointermove", x, y, t)),
    up: (x: number, y: number, t: number) => gestures.pointerUp(finger("pointerup", x, y, t)),
    cancel: (t: number) => gestures.pointerUp(finger("pointercancel", 0, 0, t)),
    mode: () => gestures.gesture?.mode,
  };
}

test("a swipe to the left takes the next page along and lets it go with its speed", () => {
  const r = reader();
  r.down(700, 400, 1000);
  r.move(695, 400, 1010);
  expect(r.asked).toEqual([]); // (not moved far enough: it may be a tap)

  r.move(660, 402, 1020);
  expect(r.mode()).toBe("turn");
  r.move(500, 405, 1060);
  r.up(500, 405, 1070);

  expect(r.asked.slice(0, 3)).toEqual([
    ["startDrag", 1, 700, 400, true],
    ["updateDrag", 660, 402],
    ["updateDrag", 500, 405],
  ]);
  const [what, back, speed] = r.asked[3];
  expect([what, back]).toEqual(["releaseDrag", false]);
  expect(speed).toBeLessThan(-1000);
  expect(r.mode()).toBeUndefined();
});

test("a swipe to the right takes the page before", () => {
  const r = reader();
  r.down(300, 400, 1000);
  r.move(360, 400, 1020);
  expect(r.asked[0]).toEqual(["startDrag", -1, 300, 400, true]);
});

test("a finger that goes up or down turns nothing", () => {
  const r = reader();
  r.down(700, 400, 1000);
  r.move(690, 460, 1020);
  r.move(600, 460, 1040);
  r.up(600, 460, 1050);
  expect(r.asked).toEqual([]);
});

test("a page is lifted as soon as its outer edge is touched, and a tap there turns it", () => {
  const r = reader();
  r.down(880, 400, 1000);
  expect(r.asked).toEqual([["startDrag", 1, 880, 400]]);
  r.up(881, 400, 1100);
  expect(r.asked[1][0]).toBe("tapDrag");
});

test("a tap on words linked to a Post-it leaves the page edge down", () => {
  const r = reader({ linked: true });
  r.down(880, 400, 1000);
  expect(r.mode()).toBe("pending");
  r.up(881, 400, 1100);
  expect(r.asked).toEqual([["tap", 880, 400, "touch", 1100]]);
});

test("a page held by its edge for long lies down again", () => {
  const r = reader();
  r.down(120, 400, 1000);
  expect(r.asked).toEqual([["startDrag", -1, 120, 400]]);
  r.up(120, 400, 2000);
  expect(r.asked[1]).toEqual(["releaseDrag", false, 0]);
});

test("a gesture the system takes away puts the page back", () => {
  const r = reader();
  r.down(700, 400, 1000);
  r.move(600, 400, 1020);
  r.cancel(1030);
  expect(r.asked.at(-1)!.slice(0, 2)).toEqual(["releaseDrag", true]);
});

test("at the end of the book a swipe does nothing", () => {
  const r = reader({ canTurn: false });
  r.down(700, 400, 1000);
  r.move(600, 400, 1020);
  expect(r.mode()).toBe("none");
});

test("a short touch in the middle of a page is a tap", () => {
  const r = reader();
  r.down(600, 400, 1000);
  r.up(602, 400, 1100);
  expect(r.asked).toEqual([["tap", 600, 400, "touch", 1100]]);
});
