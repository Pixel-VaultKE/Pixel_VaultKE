// Vercel Speed Insights — script-tag integration for a static site with no bundler.
// The old version used `import ... from '@vercel/speed-insights'`, a bare module
// specifier that browsers cannot resolve without a build step.
// Needs Speed Insights enabled for the project in the Vercel dashboard
// (until then the script request 404s harmlessly).
(function () {
  if (document.querySelector('script[data-speed-insights]')) return;
  window.si = window.si || function () { (window.siq = window.siq || []).push(arguments); };
  var s = document.createElement('script');
  s.defer = true;
  s.src = '/_vercel/speed-insights/script.js';
  s.setAttribute('data-speed-insights', '');
  document.head.appendChild(s);
})();
