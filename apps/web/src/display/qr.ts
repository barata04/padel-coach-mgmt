// A QR code to follow on a phone (S10 D8), as an SVG with a text alternative.
import { renderSVG } from "uqr";
import { el } from "./dom.ts";

export function qrBlock(url: string, label: string): HTMLElement {
  const box = el("figure", "qr");
  const img = el("div", "qr-img");
  img.setAttribute("role", "img");
  img.setAttribute("aria-label", `${label}: ${url}`);
  // renderSVG draws modules only; the URL is never inserted as markup.
  img.innerHTML = renderSVG(url, { border: 2 });
  box.append(img, el("figcaption", "", label));
  return box;
}
