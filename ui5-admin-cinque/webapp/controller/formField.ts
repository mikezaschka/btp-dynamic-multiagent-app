import type Control from 'sap/ui/core/Control';
import type Context from 'sap/ui/model/Context';
import Field from '@cinque/ui/dist/Field';
import Input from '@cinque/ui/dist/Input';
import Editor from '@cinque/ui/dist/Editor';
import Textarea from '@cinque/ui/dist/Textarea';
import NumberInput from '@cinque/ui/dist/NumberInput';
import PasswordInput from '@cinque/ui/dist/PasswordInput';
import Switch from '@cinque/ui/dist/Switch';
import Select from '@cinque/ui/dist/Select';
import MultiSelect from '@cinque/ui/dist/MultiSelect';
import SelectOption from '@cinque/ui/dist/SelectOption';
import Stack from '@cinque/ui/dist/Stack';
import Text from '@cinque/ui/dist/Text';
import type { Field as FieldData } from '../model/form';

/** The control of one described field, bound to its place in the unnamed model. */
export function formField(id: string, context: Context, changed: () => void): Control {
  const f = context.getObject() as FieldData;
  const enabled = '{= ${enabled} !== false }';
  const visible = '{= ${visible} !== false }';
  if (f.type === 'switch') {
    return new (Stack as any)(id, {gap: '1', visible, content: [
      new (Switch as any)({text: '{label}', checked: '{value}', enabled, change: changed}),
      new (Text as any)({variant: 'caption', text: '{hint}', visible: '{= !!${hint} }'}).addStyleClass('csSwitchHint')
    ]});
  }
  const common = {value: '{value}', enabled, required: !!f.required, change: changed};
  const typed = {...common, input: changed, placeholder: '{placeholder}'};
  const options = {path: 'options', template: new (SelectOption as any)({value: '{key}', text: '{text}', description: '{description}'}), templateShareable: false};
  const control: Control =
    f.type === 'markdown' ? new (Editor as any)({...typed, rows: f.rows || 4, format: 'markdown', features: 'bold italic code heading bulleted-list numbered-list source', expandable: true}) :
    f.type === 'area' || f.type === 'code' ? new (Textarea as any)({...typed, rows: f.rows || 4, expandable: !!f.expandable}) :
    f.type === 'number' ? new (NumberInput as any)({...common, input: changed, min: f.min === undefined ? '' : String(f.min), max: f.max === undefined ? '' : String(f.max)}) :
    f.type === 'secret' ? new (PasswordInput as any)({...typed, autocomplete: 'new-password'}) :
    f.type === 'select' ? new (Select as any)({...common, content: options}) :
    f.type === 'multi' ? new (MultiSelect as any)({...common, placeholder: '{placeholder}', content: options}) :
    new (Input as any)(typed);
  control.addStyleClass('csFull');
  if (f.type === 'code') control.addStyleClass('csCode');
  return new (Field as any)(id, {visible, label: '{label}', description: '{hint}', error: '{error}', required: !!f.required, content: [control]});
}
