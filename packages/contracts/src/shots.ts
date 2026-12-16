// The L3 shot taxonomy (S9 D3, domain model Q4) and court zones (S9 §3, D4). Codes are stable
// English slugs that events store; labels are PT and EN. A later version may add shots, and
// old codes stay readable: never rename or remove a code.
import { z } from "zod";

export const SHOT_TAXONOMY_VERSION = 1;

export type Label = { readonly en: string; readonly pt: string };

export const SHOT_FAMILIES = [
  { code: "serve", label: { en: "Serve", pt: "Serviço" } },
  { code: "return", label: { en: "Return", pt: "Resposta" } },
  { code: "volley", label: { en: "Volley", pt: "Vólei" } },
  { code: "overhead", label: { en: "Overhead", pt: "Remate" } },
  { code: "ground", label: { en: "Ground", pt: "Fundo" } },
  { code: "other", label: { en: "Other", pt: "Outro" } },
] as const satisfies readonly { code: string; label: Label }[];

export type ShotFamily = (typeof SHOT_FAMILIES)[number]["code"];

export const SHOTS = [
  { code: "serve", family: "serve", label: { en: "Serve", pt: "Serviço" } },
  { code: "return", family: "return", label: { en: "Return", pt: "Resposta" } },
  {
    code: "volley.forehand",
    family: "volley",
    label: { en: "Forehand volley", pt: "Vólei de direita" },
  },
  {
    code: "volley.backhand",
    family: "volley",
    label: { en: "Backhand volley", pt: "Vólei de esquerda" },
  },
  { code: "volley.drop", family: "volley", label: { en: "Drop volley (dejada)", pt: "Dejada" } },
  { code: "overhead.bandeja", family: "overhead", label: { en: "Bandeja", pt: "Bandeja" } },
  { code: "overhead.vibora", family: "overhead", label: { en: "Víbora", pt: "Víbora" } },
  { code: "overhead.smash", family: "overhead", label: { en: "Flat smash", pt: "Remate plano" } },
  {
    code: "overhead.smash_x3",
    family: "overhead",
    label: { en: "Smash por 3", pt: "Remate por 3" },
  },
  {
    code: "overhead.smash_x4",
    family: "overhead",
    label: { en: "Smash por 4", pt: "Remate por 4" },
  },
  { code: "overhead.gancho", family: "overhead", label: { en: "Gancho", pt: "Gancho" } },
  { code: "ground.forehand", family: "ground", label: { en: "Forehand", pt: "Direita" } },
  { code: "ground.backhand", family: "ground", label: { en: "Backhand", pt: "Esquerda" } },
  { code: "ground.chiquita", family: "ground", label: { en: "Chiquita", pt: "Chiquita" } },
  { code: "ground.lob", family: "ground", label: { en: "Lob (globo)", pt: "Globo" } },
  { code: "ground.bajada", family: "ground", label: { en: "Bajada", pt: "Bajada" } },
  {
    code: "ground.contrapared",
    family: "ground",
    label: { en: "Contrapared", pt: "Contraparede" },
  },
  {
    code: "ground.wall_exit",
    family: "ground",
    label: { en: "Salida de pared", pt: "Saída de parede" },
  },
  { code: "other", family: "other", label: { en: "Other", pt: "Outro" } },
] as const satisfies readonly { code: string; family: ShotFamily; label: Label }[];

export type ShotCode = (typeof SHOTS)[number]["code"];
export const ShotCode = z.enum(SHOTS.map((s) => s.code) as [ShotCode, ...ShotCode[]]);

/**
 * Six zones per half, from the hitter's side (S9 §3): net, transition and back, each split into
 * the drive (right) and revés (left) side. Where the point's last shot was hit from.
 */
export const ZONES = [
  {
    code: "N-D",
    depth: "net",
    side: "drive",
    label: { en: "Net, drive side", pt: "Rede, lado do drive" },
  },
  {
    code: "N-R",
    depth: "net",
    side: "reves",
    label: { en: "Net, revés side", pt: "Rede, lado do revés" },
  },
  {
    code: "T-D",
    depth: "transition",
    side: "drive",
    label: { en: "Transition, drive side", pt: "Transição, lado do drive" },
  },
  {
    code: "T-R",
    depth: "transition",
    side: "reves",
    label: { en: "Transition, revés side", pt: "Transição, lado do revés" },
  },
  {
    code: "B-D",
    depth: "back",
    side: "drive",
    label: { en: "Back, drive side", pt: "Fundo, lado do drive" },
  },
  {
    code: "B-R",
    depth: "back",
    side: "reves",
    label: { en: "Back, revés side", pt: "Fundo, lado do revés" },
  },
] as const satisfies readonly { code: string; depth: string; side: string; label: Label }[];

export type ZoneCode = (typeof ZONES)[number]["code"];
export const ZoneCode = z.enum(ZONES.map((z) => z.code) as [ZoneCode, ...ZoneCode[]]);

const byCode = new Map<string, { label: Label }>([...SHOTS, ...ZONES].map((x) => [x.code, x]));

/** A shot's or zone's label in a language ("pt" or "en"); an unknown code shows as itself. */
export function tagLabel(code: string, language: string): string {
  const l = byCode.get(code)?.label;
  if (!l) return code;
  return language.startsWith("pt") ? l.pt : l.en;
}
