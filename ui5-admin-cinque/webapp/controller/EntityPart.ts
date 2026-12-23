import type Event from 'sap/ui/base/Event';
import Part from './Part';
import odataCatalog, { type ODataFieldFilter } from '../shared/model/odataCatalog';
import type { ODataDefinition, ODataEntityOp, ODataEntitySet, ODataExampleQuery, ODataField } from '../shared/service/types';

type Row = Omit<ODataField, 'values'> & {index: number; meanings: string; error: string; note: string; key: boolean; open: boolean};
interface Example { description: string; select: string; filter: string; orderby: string; top: string; warning: string; number: number }
/** So many fields are drawn at a time: a set can have five hundred. */
const PAGE = 40;

/** One entity set: what it is called, what agents may do with it, and field by field what they see. */
export default class EntityPart extends Part {
  protected get leaving(): string { return this.host.text('odataEntityDiscard'); }
  private source!: ODataEntitySet;
  private original!: ODataEntitySet;
  private definition!: ODataDefinition;
  private limit = PAGE;
  private read: number[] = [];
  /** Takes the edited set, or nothing when it is to be removed. */
  private done!: (set?: ODataEntitySet) => void;

  start(set: ODataEntitySet, definition: ODataDefinition, version: string, added: boolean, done: (set?: ODataEntitySet) => void): void {
    this.original = set; this.source = JSON.parse(JSON.stringify(set)); this.definition = definition; this.done = done; this.limit = PAGE; this.read = [];
    const s = this.source, keys = (s.keys || []).map(k => k.name), text = this.host.text;
    this.host.set(this.at, {
      open: false, added, heading: added ? 'New entity set' : odataCatalog.titleOf(s), name: s.name, title: s.title || '', description: s.description || '', tab: 'fields', filter: 'all', query: '', errors: {}, issues: '', undo: '',
      keys: keys.length ? s.keys.map(k => text('odataKeyItem', [k.name, k.type])).join(', ') : text('odataNoKeys'),
      ops: Object.fromEntries(odataCatalog.ENTITY_OPS.map(op => [op, (s.operations || []).includes(op)])), opNote: '', keyNote: '',
      rows: (s.fields || []).map(({values, ...f}, index): Row => ({...f, index, meanings: odataCatalog.formatValueMeanings(values), error: '', note: version === 'v4' && !/^Edm\./.test(f.type || '') ? text('odataEnumHint') : '', key: keys.includes(f.name), open: false})),
      navigations: (s.navigations || []).map(n => { const f = odataCatalog.navigationFollow(s, n, definition); return {...n, detail: [n.target, text(n.collection ? 'odataNavCollection' : 'odataNavSingle')].join(', '), follow: text(f.key, f.args), ok: f.ok}; }),
      examples: (s.examples || []).map((e, i): Example => ({description: e.description || '', select: (e.select || []).join(', '), filter: e.filter || '', orderby: e.orderby || '', top: e.top == null ? '' : String(e.top), warning: '', number: i + 1}))
    });
    this.list(); this.settle(); this.begin();
  }

  private rows(): Row[] { return this.get('/rows'); }
  private operations(): ODataEntityOp[] { return odataCatalog.ENTITY_OPS.filter(op => this.get(`/ops/${op}`)); }
  private example({description, select, filter, orderby, top}: Example): ODataExampleQuery {
    const t = top.trim();
    return {description, filter, orderby, select: select.split(',').map(n => n.trim()).filter(Boolean), top: t ? (/^\d+$/.test(t) ? Number(t) : NaN) : null};
  }
  protected now(): ODataEntitySet {
    const s = this.source;
    return {...s, name: this.get('/name'), title: this.get('/title'), description: this.get('/description'), operations: this.operations(),
      fields: this.rows().map((r): ODataField => ({...s.fields[r.index], label: r.label, hint: r.hint, selectable: !!r.selectable, filterable: !!r.filterable, writable: !!r.writable, personal_data: !!r.personal_data,
        // Pairs nobody typed in stay as they are stored: a meaning may hold a sign that separates two.
        values: r.meanings === odataCatalog.formatValueMeanings(s.fields[r.index].values) ? s.fields[r.index].values : odataCatalog.parseValueMeanings(r.meanings)})),
      navigations: (this.get('/navigations') as any[]).map((n, i) => ({...s.navigations[i], description: n.description})), examples: (this.get('/examples') as Example[]).map(e => this.example(e))};
  }

  /** Which fields are listed is worked out when the search or the filter changes: a tick does not take its own row away. */
  private list(): void {
    const all = odataCatalog.filterFields(this.rows(), this.get('/query'), this.get('/filter') as ODataFieldFilter);
    this.listed = all; this.set('/shown', all.slice(0, this.limit)); this.set('/more', Math.max(0, all.length - this.limit)); this.set('/count', all.length);
  }
  private listed: Row[] = [];
  private unread(): Row[] { return this.listed.filter(r => !r.selectable && !r.personal_data); }
  /** What follows from the ticks. */
  private settle(): void {
    const set = this.now();
    this.set('/reads', this.rows().filter(r => r.selectable).length); this.set('/unread', this.unread().length);
    const hidden = odataCatalog.hiddenKeys(set);
    this.set('/keyNote', hidden.length ? this.host.text(hidden.length === 1 ? 'odataKeyWarningOne' : 'odataKeyWarningMany', [hidden.join(', ')]) : '');
    for (const e of this.get('/examples') as Example[]) { const w = odataCatalog.exampleWarning(set, this.example(e)); e.warning = w ? this.host.text(w.key, w.args) : ''; }
    this.set('/issues', ''); this.set('/errors', {}); this.host.refresh();
  }

  onEdit = (): void => { setTimeout(() => this.settle()); };
  onOp = (event: Event): void => {
    const op = String((event.getSource() as any).getValue()) as ODataEntityOp;
    setTimeout(() => {
      const refusal = this.get(`/ops/${op}`) ? odataCatalog.operationRefusal(this.now(), op) : '';
      if (refusal) this.set(`/ops/${op}`, false);
      this.settle(); this.set('/opNote', refusal ? this.host.text(refusal) : '');
    });
  };
  onRead = (event: Event): void => {
    const r = this.row(event);
    setTimeout(() => {
      r.note = '';
      if (r.selectable && r.personal_data) {
        r.selectable = false;
        this.host.ask({title: this.host.text('odataPersonalData'), message: this.host.text('odataPersonalDataReadConfirm', [r.name]), action: this.host.text('odataPersonalConfirm'), go: () => { r.selectable = true; this.settle(); }});
      } else if (!r.selectable && r.filterable) { r.filterable = false; r.note = this.host.text('odataFilterUnticked'); }
      this.settle();
    });
  };
  onSort = (event: Event): void => {
    const r = this.row(event);
    setTimeout(() => { r.note = ''; if (r.filterable && !r.selectable) { r.filterable = false; r.note = this.host.text('odataFilterNeedsRead'); } this.settle(); });
  };
  onMeanings = (event: Event): void => {
    const r = this.row(event);
    setTimeout(() => { const p = odataCatalog.valueMeaningsProblem(r.meanings); r.error = p ? this.host.text(`${p}Short`) : ''; this.settle(); });
  };
  onDetails = (event: Event): void => { const r = this.row(event); r.open = !r.open; this.host.refresh(); };
  onFind = (): void => { setTimeout(() => { this.limit = PAGE; this.list(); this.settle(); }); };
  onMore = (): void => { this.limit += PAGE; this.list(); };
  /** Reading only, and never a field that is marked as personal data: those are ticked one by one. */
  onReadAll = (): void => {
    const rows = this.unread(); this.read = rows.map(r => r.index);
    for (const r of rows) { r.selectable = true; r.note = ''; }
    this.settle(); this.set('/undo', this.host.text(rows.length === 1 ? 'odataReadAllDoneOne' : 'odataReadAllDone', [rows.length]));
  };
  onUndo = (): void => { for (const i of this.read) { const r = this.rows()[i]; r.selectable = r.filterable = false; } this.read = []; this.set('/undo', ''); this.settle(); };
  onAddExample = (): void => { const list = this.get('/examples') as Example[]; this.set('/examples', [...list, {description: '', select: '', filter: '', orderby: '', top: '', warning: '', number: list.length + 1}]); this.settle(); };
  onRemoveExample = (event: Event): void => { const gone = this.row(event); this.set('/examples', (this.get('/examples') as Example[]).filter(e => e !== gone).map((e, i) => ({...e, number: i + 1}))); this.settle(); };

  /** Takes the set over, unless the server would refuse it. */
  onApply = (): void => {
    const messages: string[] = [], errors: Record<string, string> = {}, text = this.host.text, unread = new Set<number>(); let tab = '';
    for (const r of this.rows()) {
      const problem = r.meanings !== odataCatalog.formatValueMeanings(this.source.fields[r.index].values) ? odataCatalog.valueMeaningsProblem(r.meanings) : '';
      if (problem) { unread.add(r.index); r.open = true; messages.push(text(problem, [r.name])); tab ||= 'fields'; }
    }
    const set = this.now();
    for (const issue of odataCatalog.entitySetIssues(set, this.definition.entity_sets.filter(e => e !== this.original).map(e => e.name))) {
      const field = /^fields\.(\d+)/.exec(issue.loc); if (field && unread.has(Number(field[1]))) continue;
      const message = text(issue.key, issue.args); messages.push(message);
      if (['name', 'title', 'description'].includes(issue.loc)) errors[issue.loc] = message;
      if (field) this.rows()[Number(field[1])].open = true;
      tab ||= /^(fields|navigations|examples)/.exec(issue.loc)?.[1] || '';
    }
    if (messages.length) {
      this.set('/errors', errors); this.set('/issues', text('odataEntityNotApplied', [messages.slice(0, 3).join(' ') + (messages.length > 3 ? ` ${text('odataEntityMoreIssues', [messages.length - 3])}` : '')]));
      if (tab) this.set('/tab', tab); this.host.refresh(); return;
    }
    const changed = this.touched || this.get('/added'); this.end(); this.done(changed ? set : this.original);
  };
  onRemove = (): void => {
    const title = odataCatalog.titleOf(this.source), blockers = odataCatalog.removalBlockers(this.definition, this.original.name), text = this.host.text;
    if (blockers.length) return this.set('/issues', blockers.map(b => text(b.key, [title, this.original.name, b.operations.join(', ')])).join(' '));
    this.host.ask({title: text('odataRemoveEntitySet'), message: text('odataRemoveEntityConfirm', [title, this.original.name]), action: text('odataRemove'), destructive: true, go: () => { this.end(); this.done(); }});
  };
}
