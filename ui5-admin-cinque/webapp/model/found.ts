import dataCatalog from '../shared/model/dataCatalog';
import type { DataSearchResult } from '../shared/service/dataCatalogTypes';

/** What a question found, in the order an agent gets it. */
export const found = {
  said: ({candidates, mode}: DataSearchResult): string => candidates.length ? `Ranked by ${mode === 'vector' ? 'meaning' : 'words'}, best first.` : 'No source fits this question.',
  rows: ({candidates}: DataSearchResult) => candidates.map((c, i) => ({title: `${i + 1}. ${dataCatalog.displayName(c)}`, href: `#/data-catalog/${c.source_kind}:${c.source_name}`, detail: [c.source_name, c.purpose, c.not_for && `Not for: ${c.not_for}`, c.keys?.length && `Key: ${c.keys.join(', ')}`].filter(Boolean).map(part => String(part).replace(/\.$/, '')).join('. ')}))
};
