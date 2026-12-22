import Control from 'sap/ui/core/Control';
import RenderManager from 'sap/ui/core/RenderManager';

let count = 0;

/**
 * The mark of the workspace: our own neutral agent icon (a speech bubble with
 * three dots), drawn in the colours of the assistant. No third-party logo.
 *
 * @namespace agent.workspace.control
 */
export default class Mark extends Control {
  static metadata = {properties: {large: {type: 'boolean', defaultValue: false}, label: {type: 'string', defaultValue: ''}}};
  static renderer = {
    apiVersion: 2,
    render(rm: RenderManager, control: Mark) {
      const id = `wsMarkGradient${++count}`;
      const label = String(control.getProperty('label'));
      rm.openStart('div', control).class('wsMark');
      if (control.getProperty('large')) rm.class('wsMarkLarge');
      if (label) rm.attr('role', 'img').attr('aria-label', label); else rm.attr('aria-hidden', 'true');
      rm.openEnd();
      rm.unsafeHtml(
        `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="6" y1="56" x2="58" y2="8">` +
        '<stop offset="0" stop-color="#1b90ff"/><stop offset="0.55" stop-color="#0070f2"/><stop offset="1" stop-color="#0040b0"/></linearGradient></defs>' +
        `<path fill="url(#${id})" d="M18 8h28a12 12 0 0 1 12 12v16a12 12 0 0 1-12 12H31.5L17.2 58.4c-1.3.9-3-.2-2.7-1.8L16 48A12 12 0 0 1 6 36V20A12 12 0 0 1 18 8Z"/>` +
        '<circle cx="21" cy="28" r="3.6" fill="#fff"/><circle cx="32" cy="28" r="3.6" fill="#fff" opacity=".82"/><circle cx="43" cy="28" r="3.6" fill="#fff" opacity=".64"/></svg>'
      );
      rm.close('div');
    }
  };
}
