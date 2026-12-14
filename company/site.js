(function () {
  var toggle = document.querySelector(".menu-toggle");
  var nav = document.querySelector(".nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "메뉴 닫기" : "메뉴 열기");
    });
  }

  var slider = document.querySelector("[data-slider]");
  if (slider) {
    var slides = Array.prototype.slice.call(slider.querySelectorAll("img"));
    var index = 0;
    function show(next) {
      index = (next + slides.length) % slides.length;
      slides.forEach(function (img, i) {
        img.hidden = i !== index;
      });
    }
    show(0);
    slider.querySelector("[data-prev]").addEventListener("click", function () {
      show(index - 1);
    });
    slider.querySelector("[data-next]").addEventListener("click", function () {
      show(index + 1);
    });
    setInterval(function () { show(index + 1); }, 4000);
  }

  var more = document.querySelector("[data-more]");
  if (more) {
    more.addEventListener("click", function () {
      more.textContent = "더 불러올 콘텐츠가 없습니다.";
      more.disabled = true;
    });
  }
})();
