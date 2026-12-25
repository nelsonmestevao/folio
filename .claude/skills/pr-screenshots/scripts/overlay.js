// Injected into every page of the video: a cursor that follows the real mouse, a ring
// on each click, and a caption bar. Headless Chrome draws no mouse of its own.
// It hangs off <html>, outside the LiveView container or the #app element a client app
// draws into, so patches and renders leave it alone, and it keeps its place in
// sessionStorage across full page loads.
(() => {
  if (window.__prshots) return;

  const KEY = "prshots-overlay";
  const saved = JSON.parse(sessionStorage.getItem(KEY) || "{}");
  const state = { x: saved.x ?? 960, y: saved.y ?? 600, caption: saved.caption ?? "" };
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(state));

  const css = `
    [id^="live-debugger"] { display: none !important; }
    #prshots-overlay, #prshots-overlay * { pointer-events: none; box-sizing: border-box; }
    #prshots-overlay { position: fixed; inset: 0; z-index: 2147483647; }
    .prshots-cursor {
      position: absolute; left: 0; top: 0; width: 28px; height: 28px;
      filter: drop-shadow(0 2px 3px rgb(0 0 0 / 0.35));
    }
    .prshots-ring {
      position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px;
      border-radius: 9999px; border: 3px solid rgb(99 102 241 / 0.9);
      background: rgb(99 102 241 / 0.18);
      animation: prshots-ring 520ms cubic-bezier(0.2, 0.7, 0.3, 1) forwards;
    }
    @keyframes prshots-ring {
      from { transform: scale(0.3); opacity: 1; }
      to { transform: scale(1.4); opacity: 0; }
    }
    .prshots-caption {
      position: absolute; left: 50%; bottom: 36px; max-width: 72%;
      padding: 14px 26px; border-radius: 16px;
      font: 500 22px/1.35 Inter, ui-sans-serif, system-ui, sans-serif; letter-spacing: -0.01em;
      color: #fff; background: rgb(17 24 39 / 0.88);
      box-shadow: 0 12px 32px -8px rgb(0 0 0 / 0.45), inset 0 0 0 1px rgb(255 255 255 / 0.08);
      backdrop-filter: blur(8px);
      opacity: 0; transform: translate(-50%, 12px);
      transition: opacity 260ms ease, transform 260ms ease;
    }
    .prshots-caption.shown { opacity: 1; transform: translate(-50%, 0); }
  `;

  const arrow = `
    <svg viewBox="0 0 28 28" width="28" height="28" xmlns="http://www.w3.org/2000/svg">
      <path d="M4 3 L4 23 L9.5 18 L13 26 L16.5 24.5 L13 16.8 L20.5 16.8 Z"
            fill="#111827" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>`;

  let root, cursor, caption;

  function place() {
    cursor.style.transform = `translate(${state.x - 4}px, ${state.y - 3}px)`;
  }

  function showCaption(text) {
    state.caption = text;
    save();
    caption.classList.remove("shown");
    if (!text) return;
    setTimeout(() => {
      caption.textContent = text;
      caption.classList.add("shown");
    }, caption.textContent ? 180 : 0);
  }

  function mount() {
    if (root?.isConnected) return;
    root = document.createElement("div");
    root.id = "prshots-overlay";
    root.innerHTML = `<style>${css}</style><div class="prshots-caption"></div><div class="prshots-cursor">${arrow}</div>`;
    document.documentElement.appendChild(root);
    cursor = root.querySelector(".prshots-cursor");
    caption = root.querySelector(".prshots-caption");
    place();
    if (state.caption) {
      caption.textContent = state.caption;
      caption.classList.add("shown");
    }
  }

  document.addEventListener(
    "mousemove",
    (event) => {
      state.x = event.clientX;
      state.y = event.clientY;
      save();
      if (cursor) place();
    },
    true,
  );

  document.addEventListener(
    "mousedown",
    (event) => {
      if (!root) return;
      const ring = document.createElement("div");
      ring.className = "prshots-ring";
      ring.style.left = `${event.clientX}px`;
      ring.style.top = `${event.clientY}px`;
      root.appendChild(ring);
      ring.addEventListener("animationend", () => ring.remove());
    },
    true,
  );

  if (document.documentElement) mount();
  document.addEventListener("DOMContentLoaded", mount);

  window.__prshots = { caption: (text) => (mount(), showCaption(text)) };
})();
