/* Vercel Speed Insights — static-HTML install (no bundler, no npm import).
   Official method for plain HTML: queue stub + deferred script served by Vercel at
   /_vercel/speed-insights/script.js. Requires Speed Insights to be enabled for the
   project in the Vercel dashboard; outside Vercel the script simply 404s harmlessly. */
(function () {
  window.si = window.si || function () { (window.siq = window.siq || []).push(arguments); };
  var s = document.createElement('script');
  s.defer = true;
  s.src = '/_vercel/speed-insights/script.js';
  document.head.appendChild(s);
})();
