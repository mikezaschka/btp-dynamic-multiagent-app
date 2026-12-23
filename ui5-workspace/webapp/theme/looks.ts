import Theming from 'sap/ui/core/Theming';
import { followUi5Theme } from '@cinque/ui/dist/ui5/theme';
import { ui5ThemeFor, ui5Themes } from '@cinque/ui/dist/ui5/themes';
import { alignUi5Density } from '@cinque/ui/dist/ui5/density';
import { alignUi5Shapes } from '@cinque/ui/dist/ui5/shapes';
import { followUi5Icons } from '@cinque/ui/dist/ui5/icons';
import { replaceIcons } from '@cinque/ui/dist/icons/registry';
import { applyDesign } from '@cinque/ui/dist/tokens/design';
import { sapIcons } from './sap-icons';

/**
 * The themes of the agent applications. This folder knows nothing of the
 * console: another UI5 application with Cinque takes it as it is, links
 * looks.css and evergreen.css, and calls applyTheme.
 *
 * A look is a family, light and dark. Horizon, Quartz and high contrast are
 * SAP's: each side of them is a theme with a name of its own.
 */
export type Look = 'evergreen' | 'cinque' | 'horizon' | 'quartz' | 'contrast';
export type Mode = 'light' | 'dark' | 'system';
export interface Choice { look: Look; mode: Mode }

const LOOKS: readonly Look[] = ['evergreen', 'cinque', 'horizon', 'quartz', 'contrast'], MODES: readonly Mode[] = ['light', 'dark', 'system'];
/** All applications of one address share the choice. */
const LOOK_KEY = 'agent-look', MODE_KEY = 'workspace-mode';

const system = {dark: window.matchMedia('(prefers-color-scheme: dark)'), contrast: window.matchMedia('(prefers-contrast: more)')};
const isDark = (mode: Mode) => mode === 'dark' || (mode === 'system' && system.dark.matches);

export function keptChoice(): Choice {
  let look = 'evergreen', mode = 'light';
  try { look = localStorage.getItem(LOOK_KEY) || look; mode = localStorage.getItem(MODE_KEY) || mode; } catch { /* A private window keeps nothing. */ }
  // Horizon was the only one of SAP, under the name of all of them.
  if (look === 'fiori') look = 'horizon';
  return {look: LOOKS.includes(look as Look) ? look as Look : 'evergreen', mode: MODES.includes(mode as Mode) ? mode as Mode : 'light'};
}

/** The theme a choice gives now: the name UI5 has for one of SAP, else that of the look. */
export function themeOf({look, mode}: Choice): string {
  if (look === 'evergreen' || look === 'cinque') return look;
  // "System" is everything the system asks for: more contrast too.
  const contrast = look === 'contrast' || (mode === 'system' && system.contrast.matches);
  return ui5ThemeFor(look === 'quartz' ? 'quartz' : 'horizon', {dark: isDark(mode), contrast}).id;
}

/** The choice that gives a theme. The mode stays as it is where the theme comes with it. */
export function choiceFor(theme: string, {mode}: Choice): Choice {
  const sap = ui5Themes.find(one => one.id === theme);
  if (!sap) return {look: theme as Look, mode};
  const look: Look = sap.contrast ? 'contrast' : sap.family;
  return {look, mode: themeOf({look, mode}) === theme ? mode : sap.mode};
}

/** Calls back when the system changes what it asks for. */
export function onSystemChange(call: () => void): void { for (const query of Object.values(system)) query.addEventListener('change', call); }

let sapIconsOn = false;

/** Puts the theme on, keeps the choice, and says which theme it is. */
export function applyTheme(choice: Choice): string {
  const {look, mode: asked} = choice, theme = themeOf(choice), sap = ui5Themes.find(one => one.id === theme);
  const root = document.documentElement, mode = isDark(asked) ? 'dark' : 'light', fiori = !!sap;
  root.dataset.look = sap ? 'fiori' : look;
  root.dataset.mode = mode;
  // For what the themes of SAP do not have in common, see looks.css.
  if (sap) root.dataset.fiori = sap.contrast ? 'contrast' : sap.family; else delete root.dataset.fiori;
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
  Theming.setTheme(sap ? theme : ui5ThemeFor('horizon', {dark: mode === 'dark'}).id);
  try { localStorage.setItem(LOOK_KEY, look); localStorage.setItem(MODE_KEY, asked); } catch { /* As above. */ }
  return theme;
}
