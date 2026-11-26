(function startDeviceReview() {
  "use strict";

  const area = document.querySelector(".area");
  const wrap = document.querySelector(".frame-wrap");
  const frame = document.querySelector("iframe");
  let width = 1440;
  let height = 960;

  function fit() {
    const scale = Math.min(1, (area.clientWidth - 40) / width);
    const fitted = scale < 1 ? " · scaled to fit" : "";
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    frame.style.transform = `scale(${scale})`;
    wrap.style.width = `${width * scale}px`;
    wrap.style.height = `${height * scale}px`;
    document.getElementById("size").textContent =
      `${width} × ${height}${fitted}`;
  }

  function selectSize(button) {
    width = Number(button.dataset.width);
    height = Number(button.dataset.height);
    document.querySelectorAll("button[data-width]").forEach((item) => {
      item.setAttribute("aria-pressed", String(item === button));
    });
    fit();
  }

  document.querySelectorAll("button[data-width]").forEach((button) => {
    const control = button;
    control.onclick = () => selectSize(button);
  });
  new ResizeObserver(fit).observe(area);
  fit();
})();
