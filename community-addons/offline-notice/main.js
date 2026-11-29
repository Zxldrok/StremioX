/* Offline Notice — sandboxed StremioX extension. */
StremioX.on('ui-ready', function () {
  if (navigator.onLine === false) {
    StremioX.showNotice('Hors ligne : le catalogue local StremioX reste disponible.');
  }
});
