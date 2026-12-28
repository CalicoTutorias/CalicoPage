/** The colours the tutor picked for their hours. They live in this browser. */

const KEYS = { recurring: 'calico_block_recurring_color', onetime: 'calico_block_onetime_color' };
export const BLOCK_COLORS_EVENT = 'calico-color-update';

/** @returns {{ recurring: string, onetime: string }} '' = the one of Calico */
export function readBlockColors() {
  return {
    recurring: localStorage.getItem(KEYS.recurring) ?? '',
    onetime: localStorage.getItem(KEYS.onetime) ?? '',
  };
}

export function saveBlockColors(colors) {
  Object.entries(KEYS).forEach(([name, key]) => {
    if (colors[name]) localStorage.setItem(key, colors[name]);
    else localStorage.removeItem(key);
  });
  window.dispatchEvent(new CustomEvent(BLOCK_COLORS_EVENT));
}
