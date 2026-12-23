/** The step of a workflow as a described form. The picture of all steps is in workflowGraph.ts. */
import { capText, type UiStep } from '../shared/model/workflowSteps';
import { emptyUiConfig, HTTP_METHODS, kindOf, uiConfigFromWire } from '../shared/model/stepKinds';
import type { StepKind, WorkflowStep } from '../shared/service/types';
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

export function stepFields(kind: StepKind, step: UiStep, agents: string[], canList: boolean, line: Line = 'once'): Field[] {
  const c = step.cfg || emptyUiConfig(kind);
  const f = (key: string, label: string, more: Partial<Field> = {}): Field => ({key, label, type: 'text', value: String((c as any)[key] ?? ''), ...more});
  const hours = (key: string) => f(key, 'Expires after (hours)', {type: 'number', min: 1, max: 720});
  switch (kind) {
    case 'agent': return [
      {key: 'agent_name', label: 'Agent', type: 'select', required: true, value: step.agent_name, options: [...new Set([...agents, ...(step.agent_name ? [step.agent_name] : [])])].map(a => ({key: a, text: agents.includes(a) ? a : `${a} (switched off or missing)`}))},
      {key: 'instructions', label: 'What to do', type: 'markdown', rows: 10, value: step.instructions},
      ...(canList ? [{key: 'fan_out', label: 'Lists the items', type: 'switch', value: step.fan_out, hint: 'Its answer is a list. Each item then runs through its branches.'} as Field,
        {key: 'max_new_items_text', label: 'New items per run', type: 'number', value: step.max_new_items_text || '', needs: 'fan_out', min: 1, max: 500, hint: 'The rest waits for the next run. Empty means all.'} as Field] : []),
      {key: 'step_timeout_seconds', label: 'Time limit in seconds', type: 'number', value: String(step.step_timeout_seconds), min: 10, max: 1800}];
    case 'condition': return [f('else_action', 'If no rule matches', {type: 'select', options: ACTIONS, hint: STOPS[line]}), f('else_output', 'Text to hand on then', {hint: 'Empty hands on what came in.'})];
    case 'transform': return [f('extract_json', 'Take this JSON path', {placeholder: 'items.0.title'}), f('regex_pattern', 'Pattern'), f('regex_replace', 'Replace with'), f('regex_flags', 'Flags', {placeholder: 'im'}),
      f('template', 'Template', {type: 'area', hint: 'Knows {{text}}, {{item.title}}, {{json.field}} and {{source.NAME}}.'}), f('truncate', 'Cut after characters')];
    case 'http': return [f('destination', 'Destination', {required: true}), f('method', 'Method', {type: 'select', options: HTTP_METHODS.map(m => ({key: m, text: m}))}), f('path', 'Path', {required: true}),
      f('query_text', 'Query (JSON)', {type: 'code', rows: 3}), f('headers_text', 'Headers (JSON)', {type: 'code', rows: 3}), f('body', 'Body', {type: 'code'}), f('content_type', 'Content type'),
      f('expect_status_text', 'Accepted statuses', {placeholder: '200, 201', hint: 'Empty accepts every 2xx.'}), f('http_timeout', 'Time limit in seconds', {type: 'number', min: 1, max: 600, hint: '1 to 600.'})];
    case 'python': return [f('code', 'Code', {type: 'code', rows: 14, required: true, expandable: true, hint: 'Has text, item, sources and json_data; what is assigned to output goes on. It runs in a sandbox and can import only some modules of the standard library.'}), f('py_timeout', 'Time limit in seconds', {type: 'number', min: 1, max: 60, hint: '1 to 60.'})];
    case 'approval': return [f('approval_title', 'Title', {required: true, placeholder: 'Approve the proposal', hint: 'One line, up to 200 characters. The person reads it in the inbox.'}), hours('approval_hours')];
    case 'input': return [f('input_title', 'Title', {required: true, placeholder: 'Which cost centre?', hint: 'One line, up to 200 characters.'}), f('input_question', 'Question', {type: 'area', required: true, hint: 'Up to 2,000 characters.'}), hours('input_hours')];
  }
}
/** What a step stands on: the main line, a branch, or what runs for each item after the branches. */
export type Line = 'once' | 'branch' | 'after';
const STOPS: Record<Line, string> = {
  once: 'Stop here ends the run, and it counts as succeeded.',
  branch: 'Stop here skips the rest of the branch for the item. What comes after the branches still runs.',
  after: 'Stop here skips the steps after this one for the item, which counts as succeeded.'
};
const ACTIONS: Option[] = [{key: 'continue', text: 'Go on'}, {key: 'stop', text: 'Stop here'}];
/** Puts the values of the form back into the step. */
export function applyFields(step: UiStep, kind: StepKind, values: Record<string, any>): UiStep {
  const next = {...step, kind, cfg: {...(step.cfg?.kind === kind ? step.cfg : emptyUiConfig(kind))}};
  if (kind === 'agent') return {...next, agent_name: values.agent_name, instructions: values.instructions, fan_out: values.fan_out === true, max_new_items_text: values.fan_out ? String(values.max_new_items_text ?? '') : '', step_timeout_seconds: Number(values.step_timeout_seconds)};
  const numbers = ['http_timeout', 'py_timeout', 'approval_hours', 'input_hours'];
  for (const [key, value] of Object.entries(values)) (next.cfg as any)[key] = numbers.includes(key) ? (value === '' ? NaN : Number(value)) : value;
  return {...next, agent_name: '', instructions: '', fan_out: false, max_new_items_text: ''};
}
