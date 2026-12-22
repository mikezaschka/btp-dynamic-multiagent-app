import Control from 'sap/ui/core/Control';
import RenderManager from 'sap/ui/core/RenderManager';
/** Same-origin preview host. The API remains responsible for file ownership. @namespace agent.workspace.control */
export default class PreviewFrame extends Control {
  static metadata = {properties: {src: {type: 'string', defaultValue: 'about:blank'}}};
  static renderer = {
    apiVersion: 2,
    render(rm: RenderManager, control: PreviewFrame) {
      const src = String(control.getProperty('src'));
      rm.openStart('iframe', control).attr('title', 'Conversation file preview')
        .attr('src', src.startsWith('/static/chat/workspace-preview.html?') ? src : 'about:blank')
        .class('wsPreviewFrame').openEnd().close('iframe');
    }
  };
}
