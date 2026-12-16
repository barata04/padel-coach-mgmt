// Dates in the user's language (S3c). Locale "pt" shows Portuguese names, "en" English.
const locale = (lang: string) => (lang === "pt" ? "pt-PT" : "en-GB");

export const timeOf = (iso: string, lang: string) =>
  new Date(iso).toLocaleTimeString(locale(lang), { hour: "2-digit", minute: "2-digit" });

/** "Tue 15 Dec". */
export const shortDate = (d: Date, lang: string) =>
  d.toLocaleDateString(locale(lang), { weekday: "short", day: "numeric", month: "short" });

/** "Tuesday 15 December". */
export const longDate = (d: Date, lang: string) =>
  d.toLocaleDateString(locale(lang), { weekday: "long", day: "numeric", month: "long" });

export const weekdayShort = (d: Date, lang: string) =>
  d.toLocaleDateString(locale(lang), { weekday: "short" });

export const monthName = (d: Date, lang: string) =>
  d.toLocaleDateString(locale(lang), { month: "long" });

/** Local midnight of a day. */
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** "yyyy-mm-dd" of a local day, for search params. */
export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const fromDayKey = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

/** ISO → the value of an <input type="datetime-local">, in local time. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** An <input type="datetime-local"> value (local time) → ISO. */
export const fromLocalInput = (value: string) => new Date(value).toISOString();
