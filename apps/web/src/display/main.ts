// The venue TV (S10a): plain TypeScript, no React, no service worker, like the overlay (S5 D3),
// so a weak TV browser loads it fast and never runs stale code. /tv/:shareId shows one match,
// /tv/t/:shareId a tournament's court board. The last view stays on screen while offline.
import "./display.css";
import type { LiveSnapshot, PublicTournament } from "@padel-coach-mgmt/contracts";
import { boardModel, FINISHED_STAYS_MS, renderBoard } from "./board.ts";
import { el } from "./dom.ts";
import { renderMatch } from "./match.ts";
import { parseTvOptions } from "./options.ts";
import { qrBlock } from "./qr.ts";
import { keepAwake, shiftAt, watchReleases } from "./tv.ts";
import { TV_WORDS } from "./words.ts";

/** After this long without a connection the TV says "Reconnecting" (as the overlay, S5 §4). */
export const RECONNECTING_AFTER_MS = 30_000;

function start() {
  const root = document.getElementById("tv");
  const parts = location.pathname.split("/").filter(Boolean); // ["tv", id] or ["tv", "t", id]
  const board = parts[1] === "t";
  const shareId = decodeURIComponent((board ? parts[2] : parts[1]) ?? "");
  if (!root || !shareId) return;
  const o = parseTvOptions(location.search);
  const w = TV_WORDS[o.lang];
  document.documentElement.lang = o.lang;
  document.documentElement.className = o.theme;
  document.title = `${board ? w.standings : w.live} · Padel Coach Mgmt`;
  const id = encodeURIComponent(shareId);
  const followUrl = `${location.origin}${board ? `/t/${id}` : `/live/${id}`}`;
  const qr = o.qr ? qrBlock(followUrl, w.follow) : null;

  let offlineSince: number | null = null;
  let lastChange = Date.now();
  let match: LiveSnapshot | null = null;
  let tournament: PublicTournament | null = null;
  const seenLive = new Set<string>();
  const finishedAt = new Map<string, number>();

  const draw = () => {
    const now = Date.now();
    const [x, y] = shiftAt(now);
    root.style.transform = `translate(${x}px, ${y}px)`;
    const conn = {
      offline: offlineSince !== null,
      reconnecting: offlineSince !== null && now - offlineSince >= RECONNECTING_AFTER_MS,
    };
    if (match) renderMatch(root, match, o, w, conn, qr);
    if (tournament) {
      const recent = new Set(
        [...finishedAt].filter(([, t]) => now - t < FINISHED_STAYS_MS).map(([f]) => f),
      );
      renderBoard(root, boardModel(tournament, recent, w), o, w, conn, now, qr);
    }
  };

  const notLive = () => {
    const main = el("main", "tv-gone");
    main.append(el("h1", "", w.notLive));
    root.replaceChildren(main);
  };

  const source = new EventSource(board ? `/api/t/${id}/stream` : `/api/live/${id}/stream`);
  if (board) {
    source.addEventListener("tournament", (e) => {
      const t = JSON.parse((e as MessageEvent).data) as PublicTournament;
      const now = Date.now();
      for (const [f, m] of Object.entries(t.matches)) {
        if (m.status === "live") seenLive.add(f);
        else if (seenLive.has(f) && !finishedAt.has(f)) finishedAt.set(f, now);
      }
      tournament = t;
      lastChange = now;
      draw();
    });
    source.addEventListener("ended", () => {
      source.close();
      notLive();
    });
  } else {
    const take = (s: LiveSnapshot) => {
      match = s;
      lastChange = Date.now();
      draw();
    };
    source.addEventListener("snapshot", (e) =>
      take(JSON.parse((e as MessageEvent).data) as LiveSnapshot),
    );
    source.addEventListener("message", (e) =>
      take((JSON.parse(e.data) as { snapshot: LiveSnapshot }).snapshot),
    );
    source.addEventListener("end", (e) => {
      const { reason } = JSON.parse((e as MessageEvent).data) as { reason?: string };
      source.close();
      if (reason === "revoked") notLive();
    });
  }
  source.onopen = () => {
    offlineSince = null;
    draw();
  };
  source.onerror = () => {
    // A link that was never live answers 404: the stream closes for good.
    if (source.readyState === EventSource.CLOSED && !match && !tournament) {
      notLive();
      return;
    }
    offlineSince ??= Date.now();
    draw();
  };
  setInterval(draw, 1000);
  keepAwake();
  watchReleases(() => lastChange);
}

start();
