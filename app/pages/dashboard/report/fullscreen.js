// A diagram can fill the window. It is the page that does this, not the
// browser's own full-screen mode: the evidence panel is a different part of
// the page, and clicking something in a diagram has to keep opening it. While
// a diagram fills the window, the panel is laid over its right edge and the
// diagram makes room for it.

import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';

/** The diagram that fills the window now; one at a time. */
const current = shallowRef(null);
/** Whether the evidence panel is open; a diagram that fills the window leaves it room. */
export const panelOpen = ref(false);
/** Whether some diagram fills the window: the evidence panel then lies over the page instead of beside it. */
export const anyFull = computed(() => current.value !== null);

/**
 * Whether a turn of the wheel over a diagram zooms it. Two fingers moved over a trackpad arrive as the same
 * event, and a reader on the way down the page must not have a diagram take it: in the page a diagram zooms
 * on a pinch (which browsers report as a wheel with Ctrl) or with ⌘ / Ctrl held, and lets the rest scroll
 * the page. A diagram that fills the window has no page to scroll, and zooms on any turn.
 */
export function wheelZooms(event, full) {
  return full || event.ctrlKey || event.metaKey;
}

/** The width of the evidence panel next to a diagram that fills the window. */
export const PANEL_WIDTH = 440;

function onKey(event) {
  // Escape first closes whatever Element Plus has open on top (a message box, a dropdown).
  if (event.key === 'Escape' && current.value !== null && !document.querySelector('.el-overlay, .el-popper[aria-hidden="false"]')) {
    current.value.exit();
  }
}

function lockPage(locked) {
  document.documentElement.style.overflow = locked ? 'hidden' : '';
  if (locked) {
    window.addEventListener('keydown', onKey);
  } else {
    window.removeEventListener('keydown', onKey);
  }
}

/**
 * @param resized called after the diagram has changed size, so that it can fit itself to the new one
 * @returns `{ full, toggle }`: whether this diagram fills the window, and the switch
 */
export function useFullscreen(resized) {
  const full = ref(false);
  const self = { exit };

  async function settle() {
    await nextTick();
    // The drawing libraries measure their element on the next frame.
    requestAnimationFrame(() => requestAnimationFrame(() => resized?.()));
  }

  function exit() {
    if (!full.value) return;
    full.value = false;
    if (current.value === self) {
      current.value = null;
      lockPage(false);
    }
    settle();
  }

  function enter() {
    current.value?.exit();
    current.value = self;
    full.value = true;
    lockPage(true);
    settle();
  }

  function toggle() {
    if (full.value) exit();
    else enter();
  }

  onBeforeUnmount(exit);

  // The panel opening or closing changes the room a diagram that fills the window has.
  watch(panelOpen, () => {
    if (full.value) settle();
  });

  return { full, toggle };
}
