/*
 * Badge Note — minimal sandboxed StremioX extension.
 * Only the 'badge' permission is granted; no network or Stremio data access.
 */
StremioX.on('ui-ready', function () {
  StremioX.setBadgeText('SX');
});
