/** The address of the SAPUI5 administration: behind the approuter, or its own development server. */
export function editorAddress(at = ''): string {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  return local ? `http://${location.hostname}:8080/index.html${at}` : `/admin/${at}`;
}
