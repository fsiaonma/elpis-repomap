// Shared SVG mark and favicon helper for elpis-repomap.
// The mark mirrors elpis-observe-platform's compact 32x32 rounded-square badge:
// a repo root branching to two mapped module nodes over the project's blue-violet gradient.

export const FAVICON_URL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='32' y2='32' gradientUnits='userSpaceOnUse'%3E%3Cstop offset='0%25' stop-color='%234d8ff5'/%3E%3Cstop offset='100%25' stop-color='%238b7bff'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='8' fill='url(%23g)'/%3E%3Cpath d='M16 11v5M10.5 20.5V18a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5' fill='none' stroke='%23fff' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3Crect x='12.5' y='7' width='7' height='5' rx='1.6' fill='%23fff'/%3E%3Ccircle cx='10.5' cy='22' r='2.75' fill='%23fff'/%3E%3Ccircle cx='21.5' cy='22' r='2.75' fill='%23fff'/%3E%3C/svg%3E";

/** Replace elpis's default `/static/logo.png` icon with the project's SVG favicon. */
export function applyFavicon() {
  if (typeof document === 'undefined') return;
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'icon');
    document.head.appendChild(link);
  }
  link.setAttribute('type', 'image/svg+xml');
  link.setAttribute('href', FAVICON_URL);
}
