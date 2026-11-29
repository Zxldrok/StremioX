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
        announce("Command copied to clipboard.");
      }).catch(function () {
        announce(fallbackCopy(text) ? "Command copied to clipboard." : "Copy failed — select the command manually.");
      });
      return;
    }
    announce(fallbackCopy(text) ? "Command copied to clipboard." : "Copy failed — select the command manually.");
  });
})();
