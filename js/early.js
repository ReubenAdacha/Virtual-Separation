/* Classic (non-module) script that runs before the page paints.
   1. applies the saved theme so dark-mode users never see a white flash
   2. checks that the browser is modern enough and says so politely if not
   3. shows one calm banner if something unexpected breaks (saved data is not touched) */
(function () {
  var root = document.documentElement;
  try {
    var t = localStorage.getItem('rubylabx:theme');
    if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    root.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked: the module script chooses a theme later */ }

  function banner(text, kind) {
    function show() {
      if (document.getElementById('app-banner')) return;
      var b = document.createElement('div');
      b.id = 'app-banner'; b.className = 'app-banner'; b.setAttribute('role', kind === 'old' ? 'alert' : 'status');
      b.textContent = text;
      var x = document.createElement('button'); x.type = 'button'; x.textContent = 'Dismiss'; x.onclick = function () { b.remove(); };
      b.appendChild(x); document.body.insertBefore(b, document.body.firstChild);
    }
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }

  var modern = typeof [].at === 'function' && typeof Object.hasOwn === 'function' && 'ResizeObserver' in window &&
    window.HTMLDialogElement && typeof HTMLDialogElement.prototype.showModal === 'function' && window.CSS && CSS.supports && CSS.supports('selector(:focus-visible)');
  if (!modern) banner('Your browser is too old to run Ruby LabX properly. Please update to a current version of Chrome, Edge, Firefox or Safari (from 2022 or later).', 'old');

  window.addEventListener('error', function (e) {
    if (e && e.message) banner('Something went wrong on this page. Your saved scores and notebook are safe. Try reloading the page.', 'err');
  });
  window.addEventListener('unhandledrejection', function () {
    banner('Something went wrong on this page. Your saved scores and notebook are safe. Try reloading the page.', 'err');
  });
})();
