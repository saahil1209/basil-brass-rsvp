/** Browser storage key for the chosen theme. With nothing stored, the page follows the system setting. */
export const THEME_STORAGE_KEY = "bb-theme";

/**
 * Runs in <head> before first paint so a saved theme never flashes the wrong colours.
 * A constant string with no user input, so inlining it is safe.
 */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
