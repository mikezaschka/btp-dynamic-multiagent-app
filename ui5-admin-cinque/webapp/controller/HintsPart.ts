import Part, { type Host } from './Part';
import dataCatalog, { type HintsForm } from '../shared/model/dataCatalog';
import { AdminError } from '../shared/service/AdminService';
import type { DataHintsUpdate, DataNode } from '../shared/service/dataCatalogTypes';

const lines = (text: string): string[] => text.split('\n').map(line => line.trim()).filter(Boolean);

/** What agents are told about one entry of the catalogue: the source, an entity set, a field, a query or a function. */
export default class HintsPart extends Part {
  protected readonly leaving = 'What you wrote is not saved.';
  private node!: DataNode;
  private stored!: HintsForm;
  private send!: (id: DataNode['id'], body: DataHintsUpdate) => Promise<void>;

  constructor(host: Host, at: string) { super(host, at); }

  start(node: DataNode, about: string, send: HintsPart['send']): void {
    this.node = node; this.stored = dataCatalog.hintsOf(node); this.send = send; const {label, purpose, not_for, synonyms, examples, readable} = this.stored;
    this.host.set(this.at, {open: false, heading: dataCatalog.displayName(node), about, isSource: node.kind === 'source', label, purpose, not_for, synonyms: synonyms.join('\n'), examples: examples.join('\n'), readable: !!readable, errors: {}, error: '', saving: false});
    this.begin();
  }
  protected now(): HintsForm {
    const {label, purpose, not_for, synonyms, examples, readable} = this.host.get(this.at);
    return {label, purpose, not_for, synonyms: lines(synonyms), examples: lines(examples), readable};
  }
  /** Sends what differs. A refused field is marked, and the dialog stays. */
  onApply = async (): Promise<void> => {
    const body = dataCatalog.hintsUpdate(this.stored, this.now()); if (this.get('/saving')) return;
    if (!dataCatalog.hasChanges(body)) return this.end();
    this.set('/saving', true); this.set('/errors', {}); this.set('/error', '');
    try { await this.send(this.node.id, body); this.end(); }
    catch (e) {
      const errors = e instanceof AdminError && e.status === 422 ? dataCatalog.hintErrors(e.fieldErrors, e.detail) : {};
      this.set('/errors', errors); if (!Object.keys(errors).length) this.set('/error', e instanceof AdminError && e.detail || this.host.text('dcHintsSaveFailed'));
    } finally { this.set('/saving', false); }
  };
}
