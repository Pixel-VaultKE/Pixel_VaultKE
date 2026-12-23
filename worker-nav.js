/* Pixel Hub worker navigation: three groups (Do Now / Report / History).
   Presentation only. Cards keep their ids and handlers; this file only
   toggles .active-section on cards tagged data-wsection and .active on the
   matching nav buttons. Nothing here reads or writes Firebase. */
function showWorkerSection(name) {
  document.querySelectorAll('[data-wsection]').forEach(function (el) {
    el.classList.toggle('active-section', el.getAttribute('data-wsection') === name);
  });
  document.querySelectorAll('[data-wnav]').forEach(function (btn) {
    btn.classList.toggle('active', btn.getAttribute('data-wnav') === name);
  });
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
}
document.addEventListener('DOMContentLoaded', function () { showWorkerSection('now'); });
