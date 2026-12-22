import Theming from 'sap/ui/core/Theming';
import { followUi5Theme } from '@cinque/ui/dist/ui5/theme';
import { alignUi5Density } from '@cinque/ui/dist/ui5/density';
import { alignUi5Shapes } from '@cinque/ui/dist/ui5/shapes';
import { followUi5Icons } from '@cinque/ui/dist/ui5/icons';
import { replaceIcons } from '@cinque/ui/dist/icons/registry';
import { applyDesign } from '@cinque/ui/dist/tokens/design';
import { sapIcons } from './sap-icons';

/**
 * The looks of the agent applications. This folder knows nothing of the
 * console: another UI5 application with Cinque takes it as it is, links
 * looks.css and evergreen.css, and calls applyLook.
 */
export type Look = 'evergreen' | 'fiori' | 'cinque';
export const LOOKS: readonly Look[] = ['evergreen', 'fiori', 'cinque'];

/** All applications of one address share the choice. */
const KEY = 'agent-look';

export function keptLook(): Look {
  try { const kept = localStorage.getItem(KEY) as Look; if (LOOKS.includes(kept)) return kept; } catch { /* A private window keeps nothing. */ }
  return 'evergreen';
}

let sapIconsOn = false;

export function applyLook(look: Look, dark: boolean): void {
  const root = document.documentElement, fiori = look === 'fiori', mode = dark ? 'dark' : 'light';
  root.dataset.look = look;
  root.dataset.mode = mode;
  // Colours, shapes and heights of sap.m, from the parameters of the theme; the other two have their own.
  followUi5Theme(fiori);
  alignUi5Shapes(fiori);
  alignUi5Density(fiori);
  // The icons of SAP, inside the components too.
  if (fiori !== sapIconsOn) {
    sapIconsOn = fiori;
    followUi5Icons(fiori);
    replaceIcons(fiori ? sapIcons : {});
  }
  applyDesign(look === 'evergreen' ? {mode, accent: 'evergreen', base: 'evergreen', radius: 'lg'} : {mode});
  // UI5 says itself whether it is dark, once its theme is there.
  if (fiori) delete root.dataset.theme;
  Theming.setTheme(dark ? 'sap_horizon_dark' : 'sap_horizon');
  try { localStorage.setItem(KEY, look); } catch { /* As above. */ }
}
