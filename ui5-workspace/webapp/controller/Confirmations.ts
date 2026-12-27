import { ApiError, request } from '../service/Api';
import { cardOf, cardView, FAILED, later, waits, type Card, type CardDecision } from '../model/confirm';

const SOON = 3000, READS = 40, LONGEST = 2 ** 31 - 1;

/**
 * The requests of the connectors in the open conversation, and the reader's
 * decisions on them. It keeps what a message cannot: a decision on its way and
 * the newest reading of a card, since an answer that streams on, or is
 * replayed, brings its parts anew.
 */
export default class Confirmations {
  private cards = new Map<string, {card: Card; conversation: string; reads: number}>();
  private busy = new Map<string, CardDecision>();
  private errors = new Map<string, string>();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private changed: () => void) {}
  stop(): void { clearTimeout(this.timer); this.changed = () => { /* The page is gone. */ }; }

  /** What the views show of the `confirm` parts of one message. */
  views(parts: any[], conversation: string) {
    const out = [];
    for (const part of parts) {
      const next = cardOf(part);
      if (!next) continue;
      const known = this.cards.get(next.id), card = later(known?.card, next);
      this.cards.set(card.id, {card, conversation, reads: known?.reads || 0});
      out.push(cardView(card, this.busy.get(card.id), this.errors.get(card.id) || '', new Date()));
    }
    if (out.length) this.arm();
    return out;
  }

  /** Sends the decision once. False when there is nothing to decide any more. */
  async decide(id: string, decision: CardDecision): Promise<boolean> {
    const entry = this.cards.get(id);
    if (!entry || this.busy.has(id)) return false;
    if (!waits(entry.card, new Date())) { this.changed(); return false; }
    this.busy.set(id, decision); this.errors.delete(id); this.changed();
    try { this.keep(id, await request<Card>(this.path(id), 'POST', {decision, digest: entry.card.digest || ''})); }
    catch (e) {
      const refused = e instanceof ApiError && e.status < 500;
      // 409: decided elsewhere, expired or changed. No answer: it may have arrived all the same.
      if (!refused || (e as ApiError).status === 409) await this.read(id);
      if (refused) this.errors.set(id, (e as ApiError).message);
      else if (waits(this.cards.get(id)!.card, new Date())) this.errors.set(id, FAILED);
    } finally { this.busy.delete(id); this.changed(); }
    return true;
  }

  private path(id: string) { return `/chat/api/conversations/${encodeURIComponent(this.cards.get(id)!.conversation)}/confirmations/${encodeURIComponent(id)}`; }
  private keep(id: string, card: Card) { const entry = this.cards.get(id)!; if (card?.id === id) entry.card = later(entry.card, card); }
  private async read(id: string) { try { this.keep(id, await request<Card>(this.path(id))); } catch { /* The card keeps what it has. */ } }

  /** The next moment a card changes without the reader: it expires, or what was sent from elsewhere has an outcome. */
  private arm() {
    clearTimeout(this.timer);
    const now = Date.now();
    let wait = Infinity; const sending: string[] = [];
    for (const [id, {card, reads}] of this.cards) {
      if (this.busy.has(id)) continue;
      if (card.status === 'sending' && reads < READS) { sending.push(id); wait = Math.min(wait, SOON); }
      else if (waits(card, new Date(now)) && card.expires_at) wait = Math.min(wait, Date.parse(card.expires_at) - now + 50);
    }
    if (!(wait <= LONGEST)) return;
    this.timer = setTimeout(() => void (async () => {
      if (wait === SOON) await Promise.all(sending.map(id => { this.cards.get(id)!.reads++; return this.read(id); }));
      this.changed();
    })(), wait);
  }
}
