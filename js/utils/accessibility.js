/** A region that scrolls sideways must be reachable and operable from the keyboard (WCAG 2.1.1).
 *  Tables are built after the page loads, so watch for them and make each one focusable only while it overflows. */
function sync(el) {
  const scrolls = el.scrollWidth > el.clientWidth + 1;
  if (scrolls) { el.tabIndex = 0; el.setAttribute('role', 'region'); if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', 'Table. Scrolls sideways.'); }
  else { el.removeAttribute('tabindex'); el.removeAttribute('role'); if (el.getAttribute('aria-label') === 'Table. Scrolls sideways.') el.removeAttribute('aria-label'); }
}

export function initScrollRegions() {
  const ro = new ResizeObserver((entries) => entries.forEach((e) => sync(e.target)));
  const watch = (el) => { if (!el.__watched) { el.__watched = true; ro.observe(el); sync(el); } };
  document.querySelectorAll('.table-wrap').forEach(watch);
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => {
    if (n.nodeType !== 1) return;
    if (n.matches?.('.table-wrap')) watch(n);
    n.querySelectorAll?.('.table-wrap').forEach(watch);
  }))).observe(document.body, { childList: true, subtree: true });
}
