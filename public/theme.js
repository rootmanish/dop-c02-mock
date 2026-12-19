(() => {
  const d = document.documentElement, m = matchMedia("(prefers-color-scheme: dark)"), set = () => { d.dataset.theme = m.matches ? "dark" : "light"; };
  d.classList.add("js"); set(); m.addEventListener("change", set);
})();
