// Sets data-theme on <html> from the OS light/dark setting, before first paint, and follows changes.
// tokens.css switches colours on [data-theme]. An external file because the CSP allows no inline scripts.
(() => {
  const m = matchMedia("(prefers-color-scheme: dark)"), set = () => { document.documentElement.dataset.theme = m.matches ? "dark" : "light"; };
  set(); m.addEventListener("change", set);
})();
