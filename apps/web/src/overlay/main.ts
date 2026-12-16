// The OBS browser-source overlay (S5 §4, D3): plain TypeScript, no React, no service worker,
// so a source loads fast and never runs stale code. It keeps the last score on screen when the
// stream drops and never blanks it.
import "./overlay.css";
import { parseOptions, render, type Snap, type Words } from "./render.ts";

const WORDS: Record<"pt" | "en", Words> = {
  en: {
    live: "Live",
    final: "Final",
    scheduled: "Not started",
    reconnecting: "Reconnecting",
    golden: "Golden point",
    star: "Star point",
    match: "Match point",
    set: "Set point",
    break: "Break point",
    setLine: "Set {n}: points {pa}–{pb}, breaks {ba}–{bb}",
  },
  pt: {
    live: "Em direto",
    final: "Final",
    scheduled: "Por começar",
    reconnecting: "A religar",
    golden: "Ponto de ouro",
    star: "Star point",
    match: "Match point",
    set: "Set point",
    break: "Break point",
    setLine: "Set {n}: pontos {pa}–{pb}, breaks {ba}–{bb}",
  },
};

/** After this long without a connection the overlay says "Reconnecting" (S5 §4). */
export const RECONNECTING_AFTER_MS = 30_000;

function start() {
  const root = document.getElementById("overlay");
  const shareId = decodeURIComponent(location.pathname.split("/")[2] ?? "");
  if (!root || !shareId) return;
  const options = parseOptions(location.search);
  const words = WORDS[options.lang];
  document.documentElement.lang = options.lang;
  document.documentElement.style.setProperty("--scale", String(options.scale));
  root.className = `${options.layout} ${options.layout === "bug" ? options.pos : ""} ${options.theme}`;

  let snap: Snap | null = null;
  let offlineSince: number | null = null;
  let previous: Snap | null = null;
  const draw = () => {
    if (!snap) return;
    const reconnecting =
      offlineSince !== null && Date.now() - offlineSince >= RECONNECTING_AFTER_MS;
    render(root, snap, previous, options, words, { offline: offlineSince !== null, reconnecting });
    previous = snap;
  };

  const source = new EventSource(`/api/live/${encodeURIComponent(shareId)}/stream`);
  const take = (next: Snap) => {
    snap = next;
    draw();
  };
  source.addEventListener("snapshot", (e) => take(JSON.parse((e as MessageEvent).data) as Snap));
  source.addEventListener("message", (e) =>
    take((JSON.parse(e.data) as { snapshot: Snap }).snapshot),
  );
  source.addEventListener("end", (e) => {
    const { reason } = JSON.parse((e as MessageEvent).data) as { reason?: string };
    source.close();
    if (reason === "revoked") root.classList.add("hidden");
  });
  source.onopen = () => {
    offlineSince = null;
    draw();
  };
  source.onerror = () => {
    offlineSince ??= Date.now();
    draw();
  };
  setInterval(draw, 1000);
}

start();
