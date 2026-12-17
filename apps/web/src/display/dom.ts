// Tiny DOM helpers shared by the TV views.
export function el(tag: string, className = "", text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

export const timeOf = (iso: string, lang: string) =>
  new Date(iso).toLocaleTimeString(lang === "pt" ? "pt-PT" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });

/** The connection line: a dot while offline, and "Reconnecting" after a while (S5 §4). */
export function connLine(conn: Conn, words: { reconnecting: string }): HTMLElement | null {
  if (!conn.offline) return null;
  const c = el("span", "conn");
  c.dataset.testid = "offline";
  c.append(el("i"));
  if (conn.reconnecting) c.append(document.createTextNode(words.reconnecting));
  return c;
}

export interface Conn {
  readonly offline: boolean;
  readonly reconnecting: boolean;
}

/** After this long without a connection the TV says "Reconnecting" (as the overlay, S5 §4). */
export const RECONNECTING_AFTER_MS = 30_000;

/** The connection as shown: offline since a moment (or online), seen at `now`. */
export const connAt = (offlineSince: number | null, now: number): Conn => ({
  offline: offlineSince !== null,
  reconnecting: offlineSince !== null && now - offlineSince >= RECONNECTING_AFTER_MS,
});
