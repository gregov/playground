/* The graphs: line charts drawn as SVG, month by month. One axis to a chart; a legend above it and the
 * name at the end of each line, so a series is never told by its colour alone; a faint grid; and a
 * crosshair that shows the month's figures under the pointer. The series colours come in a fixed order
 * (checked for colour-blind separation against the game's dark panels) and follow the thing, not its rank. */

/** Five colours for up to five series, in this order, never cycled. */
export const SERIES = ['#26a3bd', '#d08a1c', '#d0558a', '#6aae3c', '#6f84e0'] as const;

export interface Series {
  name: string;
  values: number[];
}

export interface Chart {
  title: string;
  /** What the numbers are: "thousands a month", "points". */
  unit: string;
  months: string[];
  series: Series[];
}

const W = 560;
const H = 220;
const LEFT = 48;
const RIGHT = 108;
const TOP = 12;
const BOTTOM = 26;

/** A round step for the axis: 1, 2 or 5 times a power of ten. */
function niceStep(span: number): number {
  const raw = span / 4;
  const power = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const m = raw / power;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * power;
}

const fmt = (n: number): string => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}M` : String(Math.round(n)));

/** The chart as SVG markup, with what the hover layer needs written into data attributes. */
export function chartSvg(chart: Chart): string {
  const n = chart.months.length;
  const all = chart.series.flatMap((s) => s.values);
  let lo = Math.min(0, ...all);
  let hi = Math.max(1, ...all);
  const step = niceStep(hi - lo);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const x = (i: number): number => LEFT + (n <= 1 ? (W - LEFT - RIGHT) / 2 : (i / (n - 1)) * (W - LEFT - RIGHT));
  const y = (v: number): number => TOP + (1 - (v - lo) / (hi - lo || 1)) * (H - TOP - BOTTOM);
  const grid: string[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) {
    grid.push(`<line x1="${LEFT}" x2="${W - RIGHT}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? '#3d5a4a' : '#1c2a24'}" stroke-width="1"/>`);
    grid.push(`<text x="${LEFT - 6}" y="${y(v) + 3}" text-anchor="end" fill="#6f9c80" font-size="9">${fmt(v)}</text>`);
  }
  const every = Math.max(1, Math.ceil(n / 8));
  const labels = chart.months.map((m, i) => (i % every === 0 || i === n - 1
    ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" fill="#6f9c80" font-size="9">${m}</text>` : '')).join('');
  // the name at the end of each line, nudged apart when two ends would collide
  const ends = chart.series.map((s, k) => ({ k, y: y(s.values[n - 1] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 11) ends[i]!.y = ends[i - 1]!.y + 11;
  // and if that pushed the lowest ones off the bottom of the plot, the stack moves up instead
  const floor = H - BOTTOM - 2;
  if (ends.length > 0 && ends[ends.length - 1]!.y > floor) {
    ends[ends.length - 1]!.y = floor;
    for (let i = ends.length - 2; i >= 0; i--) ends[i]!.y = Math.min(ends[i]!.y, ends[i + 1]!.y - 11);
  }
  const lines = chart.series.map((s, k) => {
    const color = SERIES[k % SERIES.length]!;
    const points = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const end = ends.find((e) => e.k === k)!;
    const marks = n === 1 ? `<circle cx="${x(0)}" cy="${y(s.values[0] ?? 0)}" r="4" fill="${color}" stroke="#0c1512" stroke-width="2"/>` : '';
    return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${marks}
      <text x="${W - RIGHT + 6}" y="${end.y + 3}" fill="#cfe9d6" font-size="9">${s.name.length > 16 ? `${s.name.slice(0, 15)}…` : s.name}</text>`;
  }).join('');
  const data = JSON.stringify({ months: chart.months, series: chart.series, lo, hi, n });
  return `<svg viewBox="0 0 ${W} ${H}" class="block w-full" role="img" aria-label="${chart.title}, ${chart.unit}" data-chart='${data.replace(/'/g, '&#39;')}'>
    ${grid.join('')}${labels}${lines}
    <line data-ref="cross" x1="0" x2="0" y1="${TOP}" y2="${H - BOTTOM}" stroke="#cfe9d6" stroke-width="1" opacity="0"/>
    <rect x="${LEFT}" y="${TOP}" width="${W - LEFT - RIGHT}" height="${H - TOP - BOTTOM}" fill="transparent" data-ref="hit"/>
  </svg>`;
}

/** The legend: a swatch and a name for each series, in the chart's order. */
export function legendHtml(chart: Chart): string {
  return chart.series.map((s, k) => `<span class="inline-flex items-center gap-1 normal-case tracking-normal"><span class="inline-block h-0.5 w-4" style="background:${SERIES[k % SERIES.length]}"></span>${s.name}</span>`).join('');
}

/** Wires the crosshair and the readout of each chart inside a container. */
export function bindCharts(root: HTMLElement): void {
  for (const svg of root.querySelectorAll<SVGSVGElement>('svg[data-chart]')) {
    // a chart already listened to (the same one shown again) is not listened to twice
    if (svg.dataset.bound) continue;
    svg.dataset.bound = '1';
    const data = JSON.parse(svg.dataset.chart!) as { months: string[]; series: Series[]; n: number };
    const cross = svg.querySelector<SVGLineElement>('[data-ref=cross]')!;
    const hit = svg.querySelector<SVGRectElement>('[data-ref=hit]')!;
    const tip = svg.parentElement!.querySelector<HTMLElement>('[data-ref=tip]');
    const show = (event: PointerEvent): void => {
      const box = svg.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * W;
      const i = data.n <= 1 ? 0 : Math.max(0, Math.min(data.n - 1, Math.round(((px - LEFT) / (W - LEFT - RIGHT)) * (data.n - 1))));
      const cx = LEFT + (data.n <= 1 ? (W - LEFT - RIGHT) / 2 : (i / (data.n - 1)) * (W - LEFT - RIGHT));
      cross.setAttribute('x1', String(cx));
      cross.setAttribute('x2', String(cx));
      cross.setAttribute('opacity', '0.5');
      if (tip) {
        tip.innerHTML = `<b class="font-normal text-amber">${data.months[i]}</b> ${data.series.map((s, k) =>
          `<span class="ml-2 whitespace-nowrap"><span class="inline-block h-2 w-2" style="background:${SERIES[k % SERIES.length]}"></span> ${s.name}: <b class="font-normal text-ice tabular-nums">${fmt(s.values[i] ?? 0)}</b></span>`).join('')}`;
      }
    };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerleave', () => {
      cross.setAttribute('opacity', '0');
      if (tip) tip.textContent = 'Point at the chart to read a month.';
    });
  }
}
