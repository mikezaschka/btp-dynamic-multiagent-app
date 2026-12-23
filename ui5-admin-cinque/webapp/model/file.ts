/** Lets the user choose one JSON file. Nothing happens when none is chosen. */
export function pick(then: (file: File) => unknown): void {
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
  input.addEventListener('change', () => { const file = input.files?.[0]; if (file) void then(file); }); input.click();
}
/** Hands `value` to the browser as a file. */
export function save(name: string, value: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'})), link = document.createElement('a');
  link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
