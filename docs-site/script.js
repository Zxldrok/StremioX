(function () {
  "use strict";
  var button = document.getElementById("copy-install");
  var command = document.getElementById("install-command");
  var status = document.getElementById("copy-status");
  if (!button || !command || !status) return;

  var original = status.textContent;
  var resetTimer = null;

  function announce(message) {
    status.textContent = message;
    if (resetTimer !== null) window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(function () {
      status.textContent = original;
      resetTimer = null;
    }, 2600);
  }

  function fallbackCopy(text) {
    var helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.appendChild(helper);
    helper.select();
    var copied = document.execCommand("copy");
    document.body.removeChild(helper);
    return copied;
  }

  button.addEventListener("click", function () {
    var text = command.textContent || "";
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        announce("Commande copiée dans le presse-papiers.");
      }).catch(function () {
        announce(fallbackCopy(text) ? "Commande copiée dans le presse-papiers." : "Copie échouée — sélectionnez la commande manuellement.");
      });
      return;
    }
    announce(fallbackCopy(text) ? "Commande copiée dans le presse-papiers." : "Copie échouée — sélectionnez la commande manuellement.");
  });

  var langToggle = document.getElementById("lang-toggle");
  var langMenu = document.getElementById("lang-menu");
  if (langToggle && langMenu) {
    function closeMenu() {
      langMenu.hidden = true;
      langToggle.setAttribute("aria-expanded", "false");
    }
    langToggle.addEventListener("click", function (event) {
      event.stopPropagation();
      var open = langToggle.getAttribute("aria-expanded") === "true";
      langMenu.hidden = open;
      langToggle.setAttribute("aria-expanded", open ? "false" : "true");
    });
    document.addEventListener("click", function (event) {
      if (!langMenu.hidden && !langMenu.contains(event.target)) closeMenu();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !langMenu.hidden) closeMenu();
    });
  }
})();
