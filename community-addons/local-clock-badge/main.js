/* Local Clock Badge — sandboxed StremioX extension. */
StremioX.on('ui-ready', function () {
  function paint() {
    var now = new Date();
    var hours = String(now.getHours()).padStart(2, '0');
    var minutes = String(now.getMinutes()).padStart(2, '0');
    StremioX.setBadgeText(hours + ':' + minutes);
  }
  paint();
  setInterval(paint, 30000);
});
