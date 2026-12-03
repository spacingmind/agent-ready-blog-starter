/**
 * Tiny synchronous inline script placed in <head> before stylesheets to apply the saved
 * or system dark-mode preference without a flash of the wrong theme.
 *
 * Its exact SHA-256 hash is whitelisted in the Content-Security-Policy header so CSP stays
 * strict (no 'unsafe-inline').
 */
export const THEME_INIT_SCRIPT =
  'try{var m=localStorage.getItem("color-mode");if(m==="dark"||m==="light")document.documentElement.dataset.colorMode=m;else if(matchMedia("(prefers-color-scheme:dark)").matches)document.documentElement.dataset.colorMode="dark";}catch(e){}';

export const THEME_INIT_CSP_HASH = "'sha256-1Qx2GjUjQtZ3nDRBJHfME1SgHKGwPy1FuvKDgwqeE8k='";
