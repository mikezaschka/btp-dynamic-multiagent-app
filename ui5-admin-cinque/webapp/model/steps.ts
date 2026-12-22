/** The steps of a workflow for the editor: its lanes, and a step as a described form. */
import { capText, type UiStep } from '../shared/model/workflowSteps';
import { emptyUiConfig, HTTP_METHODS, kindOf, stepListSummary, uiConfigFromWire } from '../shared/model/stepKinds';
import type { StepKind, WorkflowBranch, WorkflowStep } from '../shared/service/types';
import type { Field, Option } from './form';

export const KINDS: Record<StepKind, {text: string; icon: string; about: string}> = {
  agent: {text: 'Agent', icon: 'robot', about: 'An agent works on what the steps before it produced.'},
  condition: {text: 'Condition', icon: 'help-circle', about: 'The first rule that matches decides whether the work goes on.'},
  transform: {text: 'Transform', icon: 'transform', about: 'Reshapes text without a model.'},
  http: {text: 'HTTP call', icon: 'world', about: 'Calls a system through a BTP destination.'},
  python: {text: 'Python', icon: 'code', about: 'Runs a short script in a process of its own.'},
  approval: {text: 'Approval', icon: 'shield-check', about: 'Waits until a person approves or rejects what the step before produced.'},
  input: {text: 'Question', icon: 'message-circle', about: 'Waits until a person answers. The answer goes on to the next step.'}
};
export const kindOptions: Option[] = Object.entries(KINDS).map(([key, k]) => ({key, text: k.text, description: k.about}));

export function newStep(kind: StepKind, branch: string | null): UiStep {
  return {branch_key: branch, position: 0, agent_name: '', instructions: '', fan_out: false, step_timeout_seconds: 300, kind, config: {}, cfg: emptyUiConfig(kind), agentOptions: [], branchOptions: [], max_new_items_text: ''};
}
export const editorStep = (s: WorkflowStep): UiStep => ({...s, kind: kindOf(s), cfg: uiConfigFromWire(kindOf(s), s.config), max_new_items_text: capText(s), agentOptions: [], branchOptions: []});

export interface Lane { key: string; title: string; hint: string; branch: string | null; after: boolean; rows: any[] }
/** The order things run in: the main line up to the step that lists items, each branch, then what runs after the branches. */
export function lanes(steps: UiStep[], branches: WorkflowBranch[]): Lane[] {
  const main = steps.map((s, i) => ({s, i})).filter(x => !x.s.branch_key), fan = main.findIndex(x => x.s.fan_out && kindOf(x.s) === 'agent');
  const row = (list: {s: UiStep; i: number}[]) => list.map(({s, i}, at) => {
    const kind = kindOf(s), k = KINDS[kind];
    return {index: i, no: at + 1, title: kind === 'agent' ? s.agent_name || 'No agent chosen' : k.text, summary: stepListSummary(s), icon: k.icon, kind: k.text, fan: kind === 'agent' && s.fan_out, cap: s.max_new_items_text || '', up: at > 0, down: at < list.length - 1};
  });
  const out: Lane[] = [{key: 'main', title: 'Main line', hint: fan < 0 ? 'Runs once, step by step.' : 'Runs once. Its last step lists the items.', branch: null, after: false, rows: row(fan < 0 ? main : main.slice(0, fan + 1))}];
  for (const b of branches) out.push({key: `branch:${b.key}`, title: `Branch ${b.key}`, hint: b.description || 'Runs for each item that is sent here.', branch: b.key, after: false, rows: row(steps.map((s, i) => ({s, i})).filter(x => x.s.branch_key === b.key))});
  if (fan >= 0) out.push({key: 'after', title: 'After the branches', hint: 'Runs for each item with the results of its branches.', branch: null, after: true, rows: row(main.slice(fan + 1))});
  return out;
}

export function stepFields(kind: StepKind, step: UiStep, agents: string[], mainLine: boolean): Field[] {
  const c = step.cfg || emptyUiConfig(kind);
  const f = (key: string, label: string, more: Partial<Field> = {}): Field => ({key, label, type: 'text', value: String((c as any)[key] ?? ''), ...more});
  const hours = (key: string) => f(key, 'Expires after (hours)', {type: 'number', min: 1, max: 720});
  switch (kind) {
    case 'agent': return [
      {key: 'agent_name', label: 'Agent', type: 'select', required: true, value: step.agent_name, options: [...new Set([...agents, ...(step.agent_name ? [step.agent_name] : [])])].map(a => ({key: a, text: agents.includes(a) ? a : `${a} (not found)`}))},
      {key: 'instructions', label: 'What to do', type: 'area', rows: 8, value: step.instructions},
      ...(mainLine ? [{key: 'fan_out', label: 'Lists the items', type: 'switch', value: step.fan_out, hint: 'Its answer is a list. Each item then runs through its branches.'} as Field,
        {key: 'max_new_items_text', label: 'New items per run', type: 'number', value: step.max_new_items_text || '', needs: 'fan_out', min: 1, max: 500, hint: 'The rest waits for the next run. Empty means all.'} as Field] : []),
      {key: 'step_timeout_seconds', label: 'Time limit in seconds', type: 'number', value: String(step.step_timeout_seconds), min: 10, max: 1800}];
    case 'condition': return [f('else_action', 'If no rule matches', {type: 'select', options: ACTIONS}), f('else_output', 'Text to hand on then', {hint: 'Empty hands on what came in.'})];
    case 'transform': return [f('extract_json', 'Take this JSON path', {placeholder: 'items.0.title'}), f('regex_pattern', 'Pattern'), f('regex_replace', 'Replace with'), f('regex_flags', 'Flags', {placeholder: 'im'}),
      f('template', 'Template', {type: 'area', hint: 'Knows {{text}}, {{item.title}}, {{json.field}} and {{source.NAME}}.'}), f('truncate', 'Cut after characters')];
    case 'http': return [f('destination', 'Destination', {required: true}), f('method', 'Method', {type: 'select', options: HTTP_METHODS.map(m => ({key: m, text: m}))}), f('path', 'Path', {required: true}),
      f('query_text', 'Query (JSON)', {type: 'code', rows: 3}), f('headers_text', 'Headers (JSON)', {type: 'code', rows: 3}), f('body', 'Body', {type: 'code'}), f('content_type', 'Content type'),
      f('expect_status_text', 'Accepted statuses', {placeholder: '200, 201', hint: 'Empty accepts every 2xx.'}), f('http_timeout', 'Time limit in seconds', {type: 'number', min: 1})];
    case 'python': return [f('code', 'Code', {type: 'code', rows: 14, required: true}), f('py_timeout', 'Time limit in seconds', {type: 'number', min: 1})];
    case 'approval': return [f('approval_title', 'Title', {required: true, hint: 'What the person reads in the inbox.'}), hours('approval_hours')];
    case 'input': return [f('input_title', 'Title', {required: true}), f('input_question', 'Question', {type: 'area', required: true}), hours('input_hours')];
  }
}
const ACTIONS: Option[] = [{key: 'continue', text: 'Go on'}, {key: 'stop', text: 'Stop here'}];
/** Puts the values of the form back into the step. */
export function applyFields(step: UiStep, kind: StepKind, values: Record<string, any>): UiStep {
  const next = {...step, kind, cfg: {...(step.cfg?.kind === kind ? step.cfg : emptyUiConfig(kind))}};
  if (kind === 'agent') return {...next, agent_name: values.agent_name, instructions: values.instructions, fan_out: values.fan_out === true, max_new_items_text: values.fan_out ? String(values.max_new_items_text ?? '') : '', step_timeout_seconds: Number(values.step_timeout_seconds)};
  const numbers = ['http_timeout', 'py_timeout', 'approval_hours', 'input_hours'];
  for (const [key, value] of Object.entries(values)) (next.cfg as any)[key] = numbers.includes(key) ? (value === '' ? NaN : Number(value)) : value;
  return {...next, agent_name: '', instructions: '', fan_out: false, max_new_items_text: ''};
}
