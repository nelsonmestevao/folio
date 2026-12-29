import { type PointerEvent, useEffect, useLayoutEffect, useRef } from "react";

import { Icon, IconButton } from "@/components/icon";
import { Popover } from "@/components/popover";
import { act, type ToolsView } from "@/engine/events.ts";
import { drawTool } from "@/engine/pictures.ts";
import { PLACED } from "@/engine/tools.ts";
import { useEngine } from "@/hooks/use-engine";
import { useNarrow } from "@/hooks/use-phone-shelf";

const HOLD = 420; // ms: this long on a tool opens its settings

/** Under an open book: its pages, the tools, and what can be undone. */
export function Tray() {
  const reading = useEngine((s) => s.mode === "reading" && !s.consulting);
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
          <ReadButton />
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
        <small className="quiet page-label">Page</small>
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

/** No tool in hand: a tap and a swipe turn the page. */
function ReadButton() {
  const reads = useEngine((s) => !s.tray.tool);

  return (
    <button
      type="button"
      id="rb-read"
      className="plain"
      aria-pressed={reads}
      aria-label="Read"
      title="Read: put the tool away"
      onClick={() => act().putToolBack()}
    >
      <Icon name="open" />
    </button>
  );
}

function ToolButtons() {
  const { all, bobs, spare } = useEngine((s) => s.tools);
  const phone = useNarrow();
  const inHand = useEngine((s) => s.tray.tool);
  const open = useEngine((s) => (s.menu === "ink-pop" ? s.tools.open : null));

  // (a phone has room for six: the last one opens the rest)
  const shown = phone ? all.filter((x) => x.tool === spare || PLACED.includes(x.tool)) : all;
  return (
    <>
      {shown.map((one) => (
        <ToolButton
          key={one.tool}
          one={one}
          inHand={one.tool === inHand}
          open={one.tool === open}
          bobs={one.tool === bobs}
        />
      ))}
      {phone ? <MoreToolsButton /> : null}
    </>
  );
}

function MoreToolsButton() {
  const open = useEngine((s) => s.menu === "tools-menu");

  return (
    <button
      type="button"
      id="rb-tools"
      className="plain"
      aria-label="More tools"
      title="More tools"
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => act().toggleMenu("tools-menu")}
    >
      <Icon name="more" />
    </button>
  );
}

/** The tools that a narrow tray has no room for. The one you choose takes its last place. */
export function ToolsMenu() {
  const { all, spare } = useEngine((s) => s.tools);

  return (
    <Popover id="tools-menu" by="rb-tools" label="More tools" role="menu" over="tray">
      {all
        .filter((x) => x.tool !== spare && !PLACED.includes(x.tool))
        .map(({ tool, name, kind, rgb }) => (
          <button key={tool} type="button" role="menuitem" onClick={() => act().tapTool(tool)}>
            <i
              className="dot"
              style={{ background: kind === "eraser" ? "var(--raised)" : `rgb(${rgb.join(",")})` }}
            />
            {name}
          </button>
        ))}
    </Popover>
  );
}

type One = ToolsView["all"][number];
type ToolButtonProps = { one: One; inHand: boolean; open: boolean; bobs: boolean };

/** A tap takes it up, and the next one shows its settings. Held, or right-clicked, it shows its settings. */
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
      className={tool === "select" ? "plain" : bobs ? "pulse" : undefined}
      data-tool={tool}
      aria-pressed={inHand}
      aria-expanded={open || undefined}
      aria-label={name}
      title={tool === "select" ? name : `${name}: tap again for its settings`}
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

function ToolPicture({ one }: { one: One }) {
  return one.kind === "select" ? <Icon name="words" /> : <Drawn {...one} />;
}

function Drawn({ kind, rgb }: One) {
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
