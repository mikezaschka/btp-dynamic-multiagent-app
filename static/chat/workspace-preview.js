// Reuse the original, sanitized document/chart renderer inside the UI5 shell.
// Every file still passes the existing ownership-protected chat APIs.
import { createViewer } from './render/viewer.js';
import { getConversation } from './api.js';
const params = new URLSearchParams(location.search);
const viewer = createViewer({onClose: () => parent.postMessage({type: 'workspace-preview-close'}, location.origin)});
document.body.append(viewer.el);
try {
  const conversation = await getConversation(params.get('conversation'));
  viewer.setConversation(conversation);
  const items = viewer.items();
  const target = params.get('file') ? `file:${params.get('file')}` : items.code[0]?.key || items.files[0]?.key;
  if (target) viewer.open(target);
  else document.body.append(Object.assign(document.createElement('p'), {textContent: 'No files or completed code blocks in this conversation yet.'}));
} catch (error) {
  document.body.append(Object.assign(document.createElement('p'), {textContent: error.message || 'Preview unavailable.'}));
}
