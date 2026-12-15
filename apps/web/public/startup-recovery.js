(function () {
  var root = document.getElementById("root");
  window.setTimeout(function () {
    if (!root || root.hasChildNodes()) return;
    var retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = document.documentElement.lang.startsWith("zh")
      ? "SubNest 加载超时，点击重新加载"
      : "SubNest is taking too long. Tap to reload";
    retry.style.cssText = "display:block;margin:30vh auto 0;padding:16px;font:inherit;cursor:pointer";
    retry.onclick = function () { window.location.reload(); };
    root.appendChild(retry);
  }, 12000);
})();
