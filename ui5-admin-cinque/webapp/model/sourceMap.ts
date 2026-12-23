/** Where the sources and what is in them stand on the map. Nothing here knows a control. */
import dataCatalog from '../shared/model/dataCatalog';
import links from '../shared/model/dataCatalogLinks';
import type { DataEdgeInput, DataGraph, DataGraphNode, DataLinkKind } from '../shared/service/dataCatalogTypes';
import type { Text } from './openings';

export interface MapNode { key: string; group: string; heading: string; description: string; icon: string; x: number; y: number; source: string; selected: boolean; linkable: boolean }
export interface MapLink { key: string; from: string; to: string; label: string; kind: string; drawn: boolean; arrow: 'end' | 'none'; selected: boolean }
export type Places = Record<string, [number, number]>;
export interface MapGroup { key: string; heading: string; description: string; source: string }

export const WIDTH = 232;
/** One block with the room to the next, and the room around a source. */
const ROW = 76, COLUMN = WIDTH + 24, ROWS = 8, EDGE = 96, HEAD = 88;
/** More cannot be read, and the picture would be slow. */
export const MOST = 400;
const ICONS: Record<string, string> = {entity: 'database', query: 'chart-histogram', function: 'code', field: 'adjustments-horizontal', dimension: 'adjustments-horizontal', measure: 'coin-euro'};
const NAMES: Record<string, string> = {entity: 'Entity set', query: 'Query', function: 'Function', field: 'Field', dimension: 'Dimension', measure: 'Measure'};
const SOURCES: Record<string, string> = {odata: 'OData service', generic: 'SAP data service', ina: 'Analytical query'};

/** Without words the map holds what can be linked; with words also the fields that match. */
export const mapQuery = (agent: string, q: string): string => dataCatalog.graphQuery({agent, q, kinds: q.trim() ? [] : ['source', 'entity', 'query', 'function']});

/** What a line that was just drawn most likely says: a query adds up what an entity set holds, everything else holds the same thing. */
export function drawn(from: DataGraphNode, to: DataGraphNode): DataEdgeInput {
  const [a, b] = to.kind === 'query' && from.kind === 'entity' ? [to, from] : [from, to];
  const kind: DataLinkKind = a.kind === 'query' && b.kind === 'entity' ? 'aggregates' : 'same_object';
  return {from_id: Number(a.id), to_id: Number(b.id), kind};
}
export const linkKey = (from: string | number, to: string | number, kind: string): string => `${from}-${to}-${kind}`;

/**
 * Each source is a block of columns; the sources stand beside each other in
 * rows that make about a square. An entry the reader has moved stands where
 * it was put.
 */
export function sourceMap(graph: DataGraph, text: Text, places: Places = {}, selected = ''): {nodes: MapNode[]; links: MapLink[]; groups: MapGroup[]; left: number} {
  const all = graph.nodes || [], shown = all.filter(n => n.kind !== 'source').slice(0, MOST), names = new Map(all.filter(n => n.kind === 'source').map(n => [`${n.source_kind}:${n.source_name}`, dataCatalog.displayName(n)]));
  const bySource = new Map<string, DataGraphNode[]>();
  for (const n of shown) { const key = `${n.source_kind}:${n.source_name}`; bySource.set(key, [...bySource.get(key) || [], n]); }
  const area = [...bySource.values()].reduce((sum, list) => { const rows = Math.min(list.length, ROWS), columns = Math.ceil(list.length / ROWS); return sum + (columns * COLUMN + EDGE) * (rows * ROW + HEAD + EDGE); }, 0), wide = Math.max(Math.sqrt(area * 1.6), COLUMN);
  const nodes: MapNode[] = [], groups: MapGroup[] = []; let x = 0, y = 0, tall = 0;
  for (const [source, list] of bySource) {
    const columns = Math.ceil(list.length / ROWS), width = columns * COLUMN;
    if (x && x + width > wide) { x = 0; y += tall + HEAD + EDGE; tall = 0; }
    groups.push({key: source, heading: names.get(source) || list[0].source_name, description: SOURCES[list[0].source_kind] || '', source});
    list.forEach((n, i) => {
      const key = String(n.id), [left, top] = places[key] || [x + Math.floor(i / ROWS) * COLUMN, y + (i % ROWS) * ROW];
      nodes.push({key, group: source, heading: dataCatalog.displayName(n), description: NAMES[n.kind] || n.kind, icon: ICONS[n.kind] || 'database', x: left, y: top, source, selected: key === selected, linkable: links.LINK_NODE_KINDS.includes(n.kind)});
    });
    tall = Math.max(tall, Math.min(list.length, ROWS) * ROW); x += width + EDGE;
  }
  const here = new Set(nodes.map(n => n.key)), home = new Map(nodes.map(n => [n.key, n.source]));
  // Lines inside a source would run over its blocks; its page lists them.
  const lines = new Map<string, MapLink>();
  for (const e of graph.edges || []) {
    const from = String(e.from), to = String(e.to), key = linkKey(from, to, e.kind);
    if (e.kind === 'contains' || home.get(from) === home.get(to) || !here.has(from) || !here.has(to)) continue;
    const name = links.relationKindKey(e.kind); lines.set(key, {key, from, to, label: name ? text(name) : e.kind, kind: e.kind, drawn: e.curated === true, arrow: e.kind === 'aggregates' ? 'end' : 'none', selected: key === selected});
  }
  return {nodes, links: [...lines.values()], groups, left: all.filter(n => n.kind !== 'source').length - shown.length};
}
