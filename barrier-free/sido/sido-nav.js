(function () {
  const header = document.querySelector(".site-header");
  const inner = header && header.querySelector(".header-inner");
  const nav = inner && inner.querySelector(".site-nav");
  if (!header || !inner || !nav || inner.querySelector(".nav-toggle")) return;

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "nav-toggle";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", "메뉴 열기");
  toggle.innerHTML = '<span class="nav-toggle-bars" aria-hidden="true"><span></span><span></span><span></span></span><span class="nav-toggle-text">메뉴</span>';
  inner.insertBefore(toggle, nav);
  header.classList.add("nav-ready");

  function setOpen(open) {
    header.classList.toggle("nav-open", open);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? "메뉴 닫기" : "메뉴 열기");
    const label = toggle.querySelector(".nav-toggle-text");
    if (label) label.textContent = open ? "닫기" : "메뉴";
  }

  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(!header.classList.contains("nav-open"));
  });

  document.addEventListener("click", (event) => {
    if (!header.contains(event.target)) setOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setOpen(false);
  });
})();
