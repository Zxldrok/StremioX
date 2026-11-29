/* Version Badge — sandboxed StremioX extension. */
StremioX.on('ui-ready', function () {
  var info = StremioX.getInfo();
  StremioX.setBadgeText('v' + info.version);
});
