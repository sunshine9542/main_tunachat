(function () {
  const drops = document.querySelectorAll(".nav-drop");
  drops.forEach((drop) => {
    const btn = drop.querySelector(":scope > button");
    if (!btn) return;
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = !drop.classList.contains("open");
      drops.forEach((other) => {
        other.classList.remove("open");
        const otherButton = other.querySelector(":scope > button");
        if (otherButton) otherButton.setAttribute("aria-expanded", "false");
      });
      if (willOpen) {
        drop.classList.add("open");
        btn.setAttribute("aria-expanded", "true");
      }
    });
  });
  document.addEventListener("click", () => {
    drops.forEach((drop) => {
      drop.classList.remove("open");
      const btn = drop.querySelector(":scope > button");
      if (btn) btn.setAttribute("aria-expanded", "false");
    });
  });
})();
