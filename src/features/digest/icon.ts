// The Digest later icon, a stomach (F-27-AC2, D-058), in the line style of
// YouTube's own. Built node by node: YouTube's page takes no HTML strings.

const SVG = 'http://www.w3.org/2000/svg';
const PATHS = [
  'M8.500 2.500v3.700c0 1.300 1 1.900 2.300 1.600 1-.3 1.700-.9 2.900-1.300 3.400-1.100 6.300 1.300 6.300 5 0 5.300-3.900 9-8.800 9-2.300 0-3.700-.9-4.900-.9-1 0-1.800.6-1.800 1.900',
  'M5 2.500v4.700c0 3.300 2.300 4.900 5 4.900 1.500 0 2.200.9 2.200 1.900 0 1.500-1.600 2.500-3.700 2.500-3.200 0-6 1.700-6 5',
];

export function digestIcon(size = 24): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v));
  // The page around it may style every svg (fill, display).
  svg.style.cssText = 'fill:none;display:block;pointer-events:none';
  for (const d of PATHS) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
