/* Pixel Hub UI helpers. No dependencies. Presentation only: never touches
   Firebase, orders, payments or auth.
   - Mobile drawer:  #phBurger toggles #phDrawer (.is-open)
   - Staff menu:     .ph-staff-toggle toggles its sibling .ph-staff-menu (.open)
   - Escape / outside click close both. */
(function () {
  function $(id) { return document.getElementById(id); }
  var burger = $('phBurger'), drawer = $('phDrawer');
  function setDrawer(open) {
    if (!drawer || !burger) return;
    drawer.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.documentElement.classList.toggle('ph-lock', open);
  }
  if (burger && drawer) {
    burger.addEventListener('click', function () { setDrawer(!drawer.classList.contains('is-open')); });
    drawer.addEventListener('click', function (e) { if (e.target.closest('a')) setDrawer(false); });
  }
  document.querySelectorAll('.ph-staff-toggle').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var menu = btn.parentNode.querySelector('.ph-staff-menu');
      if (menu) menu.classList.toggle('open');
    });
  });
  document.addEventListener('click', function (e) {
    document.querySelectorAll('.ph-staff-menu.open').forEach(function (m) {
      if (!m.parentNode.contains(e.target)) m.classList.remove('open');
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    setDrawer(false);
    document.querySelectorAll('.ph-staff-menu.open').forEach(function (m) { m.classList.remove('open'); });
  });
})();
