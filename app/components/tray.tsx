import { type PointerEvent, useEffect, useLayoutEffect, useRef } from "react";

import { IconButton } from "@/components/icon";
import { act, type ToolsView } from "@/engine/events.ts";
import { drawTool } from "@/engine/pictures.ts";
import { useEngine } from "@/hooks/use-engine";

const HOLD = 420; // ms: this long on a tool opens its settings

/** Under an open book: its pages, the tools, and what can be undone. */
export function Tray() {
  const reading = useEngine((s) => s.mode === "reading");
  if (!reading) return null;

  // (the tray fades: not while the mouse is on it, a finger holds a button, or the Tab key has come to it)
  const touch = () => act().touchBar();

  return (
    <>
      <nav
        id="tray"
        aria-label="Pages and tools"
        onPointerDown={touch}
        onFocus={touch}
        onPointerOver={(event) => event.pointerType === "mouse" && act().holdBar(true)}
        onPointerLeave={() => act().holdBar(false)}
      >
        <PageButtons />
        <div className="tray-tools" role="group" aria-label="Tools">
          <ToolButtons />
        </div>
        <More />
      </nav>
      <InHand />
    </>
  );
}

function PageButtons() {
  const { left, right, canPrev, canNext, back } = useEngine((s) => s.tray);
  const open = useEngine((s) => s.menu === "goto");
  const pages = useRef<HTMLButtonElement>(null);

  function goBack() {
    pages.current?.focus({ preventScroll: true }); // (the button goes)
    act().goBack();
  }

  // (not `disabled`: at the last page the button that was pressed must keep the focus)
  return (
    <div className="tray-pages">
      {back === null ? null : (
        <IconButton
          id="rb-back"
          icon="open"
          name={`Back to page ${back}, where you were reading`}
          onClick={goBack}
        >
          <span>{back}</span>
        </IconButton>
      )}
      <IconButton
        id="rb-prev"
        icon="left"
        name="Previous page"
        aria-disabled={!canPrev}
        onClick={() => canPrev && act().turnPage(-1)}
      />
      <button
        ref={pages}
        type="button"
        id="rb-pages"
        aria-label={`Go to a page. You are at ${right ? `${left} and ${right}` : left}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => act().toggleMenu("goto")}
      >
        <span id="rb-left">{left}</span>
        {right === null ? null : <i aria-hidden="true">–</i>}
        <span id="rb-right">{right}</span>
      </button>
      <IconButton
        id="rb-next"
        icon="right"
        name="Next page"
        aria-disabled={!canNext}
        onClick={() => canNext && act().turnPage(1)}
      />
    </div>
  );
}

function ToolButtons() {
  const { all, bobs } = useEngine((s) => s.tools);
  const inHand = useEngine((s) => s.tray.tool);
  const open = useEngine((s) => (s.menu === "ink-pop" ? s.tools.open : null));

  return all.map((one) => (
    <ToolButton
      key={one.tool}
      one={one}
      inHand={one.tool === inHand}
      open={one.tool === open}
      bobs={one.tool === bobs}
    />
  ));
}

type One = ToolsView["all"][number];
type ToolButtonProps = { one: One; inHand: boolean; open: boolean; bobs: boolean };

/** A tap takes it up or puts it back. Held, or right-clicked, it shows its settings. */
function ToolButton({ one, inHand, open, bobs }: ToolButtonProps) {
  const { tool, name } = one;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);

  const letGo = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []); // (the book closed under the finger)
  function hold() {
    letGo();
    held.current = true;
    act().holdTool(tool);
  }
  function press(event: PointerEvent) {
    held.current = false;
    letGo();
    if (event.button === 0) timer.current = setTimeout(hold, HOLD);
  }
  function tap() {
    if (!held.current) act().tapTool(tool);
    held.current = false;
  }

  return (
    <button
      type="button"
      id={`rb-${tool}`}
      className={bobs ? "pulse" : undefined}
      data-tool={tool}
      aria-pressed={inHand}
      aria-expanded={open || undefined}
      aria-label={name}
      title={`${name}: hold for its settings`}
      onPointerDown={press}
      onPointerUp={letGo}
      onPointerLeave={letGo}
      onPointerCancel={letGo}
      onContextMenu={(event) => {
        event.preventDefault();
        hold();
      }}
      onKeyDown={() => (held.current = false)} // (no click comes after a right click)
      onClick={tap}
    >
      <ToolPicture one={one} />
    </button>
  );
}

function ToolPicture({ one: { kind, rgb } }: { one: One }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) void drawTool(canvas.current, kind, rgb);
  }, [kind, rgb]);

  return <canvas ref={canvas} />;
}

function More() {
  const { undo, redo, magnifier } = useEngine((s) => s.tray);

  return (
    <div className="tray-more">
      <IconButton
        id="rb-undo"
        icon="undo"
        name="Undo"
        aria-disabled={!undo}
        onClick={() => undo && act().undo()}
      />
      {/* (they come as a pair: were one alone, undoing would shift the other under your finger) */}
      {undo || redo ? (
        <IconButton
          id="rb-redo"
          icon="redo"
          name="Redo"
          aria-disabled={!redo}
          onClick={() => redo && act().redo()}
        />
      ) : null}
      <IconButton
        id="rb-mag"
        icon="glass"
        name="Reading glass"
        aria-pressed={magnifier}
        onClick={() => act().toggleMagnifier()}
      />
    </div>
  );
}

/** While you write, the tray is out of the way, and the tool in hand waits at the foot of the page. */
function InHand() {
  const tool = useEngine((s) => s.tray.tool);
  const one = useEngine((s) => s.tools.all.find((x) => x.tool === tool) ?? null);

  // (the Tab key goes to the tray itself: that comes back for it)
  return (
    <button
      type="button"
      id="tray-mini"
      aria-label="Tools"
      tabIndex={-1}
      onClick={() => act().showTray()}
    >
      {one ? <ToolPicture one={one} /> : <canvas />}
    </button>
  );
}
