/**
 * A form that is described by data: a tool entry of an agent and a step of a
 * workflow have different fields for every type. `controller/formField.ts` makes
 * the controls; nothing here knows a control.
 */
export type FieldType = 'text' | 'area' | 'markdown' | 'code' | 'number' | 'switch' | 'select' | 'multi' | 'secret';
export interface Option { key: string; text: string; description?: string }
export interface Field {
  key: string; label: string; type: FieldType; value: any;
  hint?: string; placeholder?: string; required?: boolean; options?: Option[]; min?: number; max?: number; rows?: number; expandable?: boolean;
  /** The key of a switch that has to be on. */
  needs?: string;
  /** The key of a switch that takes the place of this field. */
  unless?: string;
  enabled?: boolean; visible?: boolean; error?: string;
}

/** The values by key. A switch that lost what it needs counts as off. */
export function valuesOf(fields: Field[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const f of fields) out[f.key] = f.value;
  for (const f of fields) if (f.needs && f.type === 'switch' && !out[f.needs]) out[f.key] = false;
  return out;
}

/** Which fields can be used and seen now, by position. */
export function states(fields: Field[]): {enabled: boolean; visible: boolean; value: any}[] {
  const values = valuesOf(fields);
  return fields.map(f => ({enabled: !f.needs || !!values[f.needs], visible: !f.unless || !values[f.unless], value: values[f.key]}));
}
