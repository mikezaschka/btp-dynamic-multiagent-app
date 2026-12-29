/**
 * What a dashboard shows. There are two forms: the one an agent drew in a
 * conversation, with its data inside (agents/webchat/dashboard.py), and the
 * saved one, whose widgets only name their place in the data of the last
 * refresh (agents/webchat/dashboard_layout.py). Both become the same views
 * here. Layout and data were written by a model: every text stays a text, a
 * path reads own keys only, and what is missing shows a dash. Pure functions,
 * no HTTP and no DOM.
 */
export const LOCALE = 'en-US';
export const EMPTY = '–';
/** So many rows of a table or entries of a list are shown at first, and more with each press. */
export const PAGE = 100;
/** A list or an agenda has no scrolling of its own, so it starts short. */
export const FEW = 8;

export interface Seen { table?: boolean; shown?: number; sort?: string }
export type SeenBy = Record<string, Seen>;

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): string => typeof v === 'string' ? v : '';

const NAME = '[A-Za-z_][A-Za-z0-9_]{0,63}';
const BINDING = new RegExp(`^${NAME}(?:\\.${NAME}|\\[(?:0|[1-9][0-9]{0,3})\\])*$`);
/** The value a path names, as agents/json_paths.py reads it: `name(.name|[n])*`, own keys only. */
export function at(data: unknown, path: unknown): any {
  if (typeof path !== 'string' || path.length > 200 || !BINDING.test(path)) return null;
  let current: any = data;
  for (const m of path.matchAll(new RegExp(`(${NAME})|\\[([0-9]+)\\]`, 'g'))) {
    if (m[1] !== undefined) { if (!isObj(current) || !own(current, m[1])) return null; current = current[m[1]]; }
    else { if (!Array.isArray(current)) return null; current = current[Number(m[2])]; }
  }
  return current ?? null;
}

// ---------------------------------------------------------------- values

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const INSTANT = /^(\d{4}-\d{2}-\d{2})[Tt ](\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|z|[+-]\d{2}:?\d{2})?$/;
/** A day stays that day on every clock; an instant without a zone is UTC. */
function parseWhen(value: unknown): {date: Date; day: boolean} | null {
  if (typeof value !== 'string') return null;
  const d = DAY.exec(value);
  if (d) {
    const date = new Date(Date.UTC(+d[1], +d[2] - 1, +d[3]));
    return date.getUTCMonth() === +d[2] - 1 && date.getUTCDate() === +d[3] ? {date, day: true} : null;
  }
  const m = INSTANT.exec(value);
  if (!m) return null;
  const zone = !m[5] || m[5] === 'z' ? 'Z' : m[5].length === 5 ? `${m[5].slice(0, 3)}:${m[5].slice(3)}` : m[5];
  const date = new Date(`${m[1]}T${m[2]}:${m[3] || '00'}.${(m[4] || '').padEnd(3, '0').slice(0, 3)}${zone}`);
  return Number.isNaN(date.getTime()) ? null : {date, day: false};
}
const num = (v: number, options: Intl.NumberFormatOptions = {}) => new Intl.NumberFormat(LOCALE, {maximumFractionDigits: 2, ...options}).format(v);
const clock = (date: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, options).format(date);

/** One value in one of the formats of a layout. A value of another kind is shown as it is. */
export function format(value: unknown, kind = 'text'): string {
  if (value === null || value === undefined || value === '') return EMPTY;
  if (Array.isArray(value)) return value.every(v => v === null || typeof v !== 'object') ? value.filter(v => v !== null && v !== '').join(', ') || EMPTY : EMPTY;
  if (typeof value === 'object') return EMPTY;
  if (isNum(value)) {
    if (kind === 'number') return num(value);
    // Points: 45 is 45 %.
    if (kind === 'percent') return num(value / 100, {style: 'percent'});
    if (kind === 'currency') return num(value, {minimumFractionDigits: 2});
    if (kind === 'hours') return `${num(value)} h`;
  }
  if (kind === 'date' || kind === 'datetime' || kind === 'time') {
    const w = parseWhen(value);
    if (w?.day) return kind === 'time' ? String(value) : clock(w.date, {dateStyle: 'medium', timeZone: 'UTC'});
    if (w) return clock(w.date, kind === 'date' ? {dateStyle: 'medium'} : kind === 'time' ? {timeStyle: 'short'} : {dateStyle: 'medium', timeStyle: 'short'});
  }
  return String(value);
}
/** The figure of a tile: in full below ten thousand, short above. */
const figure = (v: number) => Math.abs(v) < 1e4 ? num(v) : num(v, {notation: 'compact', maximumFractionDigits: 1});
/** The text of a list has no format of its own: a day or a moment is told by its form. */
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}.*)?$/;
const plain = (v: unknown) => { const s = format(v, typeof v === 'string' && ISO.test(v) ? 'datetime' : 'text'); return s === EMPTY ? '' : s; };

// ---------------------------------------------------------------- tiles, charts, tables

function tile(w: any, value: unknown, delta: unknown, trend: unknown) {
  const kind = str(w.format) || 'number', percent = kind === 'percent';
  const list = Array.isArray(trend) ? trend.filter(isNum) : [];
  const unit = str(w.unit) || (percent && isNum(value) ? '%' : '');
  const d = isNum(delta) ? delta : null;
  const good = d && (w.better === 'higher' ? d > 0 : w.better === 'lower' ? d < 0 : null);
  return {
    value: isNum(value) && (kind === 'number' || percent) ? figure(value) : format(value, kind), unit,
    delta: d === null ? '' : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${figure(Math.abs(d))}${percent || unit === '%' ? '%' : ''}`,
    tone: good === true ? 'positive' : good === false ? 'negative' : 'neutral', deltaLabel: d === null ? '' : str(w.delta_label),
    trend: list.length > 1 ? {categories: list.map((_, i) => String(i + 1)), series: [{label: str(w.title), type: 'line', values: list}]} : null
  };
}

interface Column { label: string; format: string }
/** Rows of raw values under their columns: what a table shows, and the figures of a chart as a table. */
interface Grid { columns: Column[]; rows: unknown[][] }
const NUMERIC = ['number', 'percent', 'currency', 'hours'];

function sorted(rows: unknown[][], sort: string): unknown[][] {
  const m = /^c(\d+):(asc|desc)$/.exec(sort.split(',')[0]);
  if (!m) return rows;
  const i = Number(m[1]), way = m[2] === 'asc' ? 1 : -1, blank = (v: unknown) => v === null || v === undefined || v === '';
  // What is missing stands last, whichever way.
  return [...rows].sort((a, b) => {
    const x = a[i], y = b[i];
    if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y));
    return way * (isNum(x) && isNum(y) ? x - y : String(x).localeCompare(String(y), LOCALE, {numeric: true}));
  });
}
function table(grid: Grid, seen: Seen) {
  const shown = seen.shown || PAGE, sort = seen.sort || '';
  const numeric = grid.columns.map((c, i) => NUMERIC.includes(c.format) && grid.rows.some(r => isNum(r[i])));
  return {
    columns: grid.columns.map((c, i) => ({field: `c${i}`, label: c.label, type: numeric[i] ? 'number' : 'text'})),
    rows: sorted(grid.rows, sort).slice(0, shown).map((r, key) => ({key: String(key), cells: r.map((v, i) => ({text: format(v, grid.columns[i].format)}))})),
    sort, more: grid.rows.length > shown, count: grid.rows.length
  };
}

/** Two rows of one name are two columns of a chart, so the second gets a number. */
function unique(names: string[]): string[] {
  const used = new Set<string>();
  return names.map(name => { let n = name; for (let k = 2; used.has(n); k++) n = `${name} (${k})`; used.add(n); return n; });
}
/** `grid`: first the category or the horizontal measure, then one column for each series. */
function chart(type: string, w: any, grid: Grid) {
  const numbers = grid.rows.map(r => r.slice(1).map(v => isNum(v) ? v : null));
  const labels = unique(grid.columns.slice(1).map(c => c.label)), unit = str(w.unit) || (w.format === 'percent' ? '%' : ''), decimals = w.format === 'currency' ? 2 : -1;
  const base = {unit, decimals, xLabel: grid.columns[0].label, yLabel: [labels[0], unit && `in ${unit}`].filter(Boolean).join(' ')};
  if (type === 'scatter') {
    return {...base, data: {points: grid.rows.flatMap((r, i) => isNum(r[0]) && numbers[i][0] !== null ? [{label: `${i + 1}`, x: r[0], value: numbers[i][0]}] : [])}};
  }
  const categories = unique(grid.rows.map(r => format(r[0])));
  if (type === 'pie') return {...base, points: categories.flatMap((label, i) => (numbers[i][0] ?? 0) > 0 ? [{label, value: numbers[i][0]}] : [])};
  const kind = {bar: 'column', line: 'line', area: 'area'}[type];
  return {...base, stacking: w.stacked === true && type !== 'line' ? 'stacked' : 'none', legend: labels.length > 1,
    data: {categories, series: labels.map((label, i) => ({label, type: kind, values: numbers.map(r => r[i])}))}};
}

// ---------------------------------------------------------------- lists

const TAGS: Record<string, string> = {green: 'positive', red: 'destructive', orange: 'critical', yellow: 'critical', blue: 'default', grey: 'secondary'};
function tagOf(w: any, value: unknown) {
  const tag = plain(value), color = isObj(w.tag_colors) && own(w.tag_colors, tag) ? w.tag_colors[tag] : '';
  return {tag, tagVariant: typeof color === 'string' && own(TAGS, color) ? TAGS[color] : 'outline'};
}
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** What is on which day, on the reader's clock; what has no day stands at the end. */
function agenda(w: any, items: any[], shown: number) {
  const f = isObj(w.fields) ? w.fields : {}, expand = Array.isArray(w.expand) ? w.expand.filter(isObj) : [];
  const entries = items.map((item, i) => { const start = parseWhen(at(item, f.start)); return {item, i, start, end: parseWhen(at(item, f.end)), key: start ? start.day ? start.date.toISOString().slice(0, 10) : dayKey(start.date) : ''}; });
  entries.sort((a, b) => a.key !== b.key ? (!a.key ? 1 : !b.key ? -1 : a.key < b.key ? -1 : 1) : Number(!!b.start?.day) - Number(!!a.start?.day) || (a.start?.date.getTime() || 0) - (b.start?.date.getTime() || 0) || a.i - b.i);
  const days: {key: string; label: string; items: any[]}[] = [];
  for (const e of entries.slice(0, shown)) {
    if (days.at(-1)?.key !== e.key) days.push({key: e.key, label: e.key ? clock(new Date(`${e.key}T00:00:00Z`), {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'}) : 'No date', items: []});
    const time = (d: {date: Date; day: boolean}) => clock(d.date, {timeStyle: 'short'});
    const end = e.end && !e.end.day && e.start && !e.start.day ? dayKey(e.end.date) === e.key ? time(e.end) : format(at(e.item, f.end), 'datetime') : '';
    days.at(-1)!.items.push({key: String(e.i), time: !e.start ? '' : e.start.day ? 'All day' : [time(e.start), end].filter(Boolean).join(' – '),
      title: format(at(e.item, f.title)), ...tagOf(w, at(e.item, f.tag)), detail: plain(at(e.item, f.detail)),
      facts: expand.map((x: any) => ({label: str(x.label), value: format(at(e.item, x.path))}))});
  }
  return days;
}

// ---------------------------------------------------------------- the views

const CHARTS = ['bar', 'line', 'area', 'pie', 'scatter'];
interface Read { kpi?: [unknown, unknown, unknown]; grid?: Grid; items?: any[]; text?: string }

/** A widget of a saved dashboard, with the data of a refresh. */
function readSaved(w: any, data: unknown): Read {
  if (w.type === 'kpi') return {kpi: [at(data, w.value), at(data, w.delta), at(data, w.trend)]};
  if (w.type === 'text') {
    const v = typeof w.text === 'string' ? w.text : at(data, w.value);
    return {text: Array.isArray(v) ? v.map(p => format(p)).join('\n\n') || EMPTY : format(v)};
  }
  const list = at(data, w.items), items = Array.isArray(list) ? list.filter(isObj) : [];
  if (w.type === 'table') {
    const columns = Array.isArray(w.columns) ? w.columns.filter(isObj) : [];
    return {grid: {columns: columns.map((c: any, i: number) => ({label: str(c.label) || `Column ${i + 1}`, format: str(c.format) || 'text'})), rows: items.map(item => columns.map((c: any) => at(item, c.path)))}};
  }
  if (CHARTS.includes(w.type)) {
    const y = Array.isArray(w.y) ? w.y.filter(isObj) : [];
    return {grid: {columns: [{label: str(w.x_label) || str(w.x), format: w.type === 'scatter' ? 'number' : 'text'}, ...y.map((s: any, i: number) => ({label: str(s.label) || `Series ${i + 1}`, format: str(w.format) || 'number'}))],
      rows: items.map(item => [at(item, w.x), ...y.map((s: any) => at(item, s.path))])}};
  }
  return {items};
}
/** A widget as an agent drew it: `data` is {columns, rows}. */
function readDrawn(w: any): Read {
  if (w.type === 'kpi') return {kpi: [w.value, w.delta, w.trend]};
  const columns: string[] = Array.isArray(w.data?.columns) ? w.data.columns.map(String) : [], rows: unknown[][] = Array.isArray(w.data?.rows) ? w.data.rows.filter(Array.isArray) : [];
  if (w.type === 'table') return {grid: {columns: columns.map((label, i) => ({label, format: rows.some(r => isNum(r[i])) && rows.every(r => r[i] == null || isNum(r[i])) ? 'number' : 'text'})), rows}};
  const y: string[] = Array.isArray(w.y) ? w.y : [], picked = [w.x, ...y].map(name => columns.indexOf(name));
  return {grid: {columns: [{label: str(w.x), format: w.type === 'scatter' ? 'number' : 'text'}, ...y.map(label => ({label, format: str(w.format) || 'number'}))], rows: rows.map(r => picked.map(i => r[i] ?? null))}};
}

/** The unit stands under the title: the figures in a chart have no room for it. A pie shows its own shares, a scatter names its axes. */
function charted(type: string, w: any, grid: Grid) { const c = chart(type, w, grid); return {chart: c, unitText: c.unit && type !== 'scatter' ? `In ${c.unit}` : ''}; }
const NOTHING = {tile: null, chart: null, table: null, list: [] as any[], days: [] as any[], text: ''};
function view(w: any, read: (w: any) => Read, seen: Seen, index: number) {
  const type = str(w.type), title = str(w.title) || `Widget ${index + 1}`;
  const base = {id: str(w.id) || `w${index}`, title, note: str(w.note), unitText: '', wide: w.size === 2, small: type === 'kpi', isChart: false, asTable: false, more: false, ...NOTHING};
  const r = read(w);
  if (type === 'kpi') return {...base, kind: 'tile', tile: tile(w, ...r.kpi!)};
  if (type === 'text') return {...base, kind: 'text', text: r.text!};
  if (type === 'table' || CHARTS.includes(type)) {
    const grid = r.grid!, isChart = type !== 'table', asTable = !isChart || !!seen.table;
    if (!grid.rows.length || !grid.columns.length) return {...base, kind: 'empty'};
    if (asTable) return {...base, kind: 'table', isChart, asTable, table: table(grid, seen)};
    return {...base, kind: type === 'pie' || type === 'scatter' ? type : 'chart', isChart, ...charted(type, w, grid)};
  }
  const items = r.items || [], shown = seen.shown || FEW, more = items.length > shown;
  if (type !== 'list' && type !== 'agenda') return {...base, kind: 'unsupported'};
  if (!items.length) return {...base, kind: 'empty'};
  if (type === 'agenda') return {...base, kind: 'agenda', more, days: agenda(w, items, shown)};
  const f = isObj(w.fields) ? w.fields : {};
  return {...base, kind: 'list', more, list: items.slice(0, shown).map((item, i) => ({key: String(i), title: format(at(item, f.title)), subtitle: plain(at(item, f.subtitle)), ...tagOf(w, at(item, f.tag)), detail: plain(at(item, f.detail))}))};
}
/**
 * How many of the twelve columns each widget takes: a tile three, others six,
 * a wide one twice as many (six and twelve where there is little room). What is left of a row goes to the widgets in it,
 * so that no row ends in a hole.
 */
export function spans(widgets: {wide: boolean; small: boolean}[], tile = 3, other = 6): number[] {
  const out: number[] = [];
  let row: number[] = [], used = 0;
  const close = () => {
    const free = 12 - used, last = row.findLastIndex(i => !widgets[i].small);
    if (row.length && free) { if (last >= 0) out[row[last]] += free; else if (12 % row.length === 0) for (const i of row) out[i] = 12 / row.length; else out[row.at(-1)!] += free; }
    row = []; used = 0;
  };
  widgets.forEach((w, i) => { const span = Math.min(12, (w.small ? tile : other) * (w.wide ? 2 : 1)); if (used + span > 12) close(); out[i] = span; row.push(i); used += span; });
  close();
  return out;
}
/** One widget that cannot be read takes no other with it. */
function views(widgets: unknown, read: (w: any) => Read, seen: SeenBy) {
  const all = (Array.isArray(widgets) ? widgets.filter(isObj) : []).map((w, i) => {
    try { return view(w, read, seen[str(w.id) || `w${i}`] || {}, i); }
    catch { return view({id: w.id, title: w.title, type: 'unsupported'}, () => ({}), {}, i); }
  });
  const span = spans(all), narrow = spans(all, 6, 12);
  return all.map((w, i) => ({...w, place: `--ws-span: ${span[i]}; --ws-span-narrow: ${narrow[i]}`}));
}
export type WidgetView = ReturnType<typeof views>[number];
export const savedViews = (layout: any, data: unknown, seen: SeenBy = {}) => views((layout?.widgets || []).filter((w: any) => w?.hidden !== true), w => readSaved(w, data), seen);
export const drawnViews = (spec: any, seen: SeenBy = {}) => views(spec?.widgets, readDrawn, seen);
