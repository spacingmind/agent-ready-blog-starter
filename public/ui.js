(() => {
  const r = document.documentElement;
  document.querySelectorAll("[data-theme-toggle]").forEach(b => {
    const mode = () => r.dataset.colorMode || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    b.setAttribute("aria-pressed", mode() === "dark");
    b.addEventListener("click", () => {
      const n = mode() === "dark" ? "light" : "dark";
      r.dataset.colorMode = n;
      try { localStorage.setItem("color-mode", n); } catch {}
      document.querySelectorAll("[data-theme-toggle]").forEach(x => x.setAttribute("aria-pressed", n === "dark"));
    });
  });
  document.querySelectorAll("[data-copy-code]").forEach(b => {
    b.addEventListener("click", async () => {
      const cb = b.closest(".code-block");
      const code = cb && (cb.querySelector("pre code") || cb.querySelector("pre"));
      try { await navigator.clipboard.writeText(code ? code.textContent : ""); } catch {}
      const orig = b.textContent;
      b.textContent = b.dataset.copiedLabel || "Copied";
      setTimeout(() => { b.textContent = orig; }, 1500);
    });
  });
})();