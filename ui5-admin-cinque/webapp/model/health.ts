import type { CredentialHealth } from '../shared/service/types';

/** What `GET credential-health` says of a destination, beside the sign-ins the shared type names. */
interface Destination { agent: string; destination?: string; service?: string; query?: string; state: string; error?: string | null }

/**
 * What keeps an agent from reaching its systems, by the name of the agent. A
 * landscape without a destination service (`unbound`) is no trouble of one agent.
 */
export function troubles(health: CredentialHealth): Map<string, string[]> {
  const found = new Map<string, string[]>(), add = (agent: string, text: string) => { const list = found.get(agent) || []; if (!list.includes(text)) found.set(agent, [...list, text]); };
  for (const p of health.problems || []) add(p.agent, `${p.token_state === 'expired' ? 'The sign-in has expired' : 'A sign-in is missing'} for ${p.principal}. Scheduled runs fail until this person signs in again.`);
  for (const d of (health as CredentialHealth & {destinations?: Destination[]}).destinations || []) {
    if (d.state === 'missing') add(d.agent, `It uses ${d.service || d.query}, which is not registered any more.`);
    if (d.state === 'error') add(d.agent, `The destination ${d.destination} does not work. ${d.error || ''}`.trim());
  }
  return found;
}
