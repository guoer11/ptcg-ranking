/* Keep the shared mobile navigation attached to the viewport, not the scrolling header. */
(() => {
  const nav = document.querySelector('body.site-bottom-nav-page .site-nav');
  if (!nav || !nav.parentNode || nav.dataset.viewportFix === '1') return;
  nav.dataset.viewportFix = '1';
  const home = document.createComment('site-nav desktop position');
  nav.parentNode.insertBefore(home, nav);
  const mobile = window.matchMedia('(max-width: 720px)');
  const viewport = window.visualViewport;
  let frame = 0;
  function sync() {
    frame = 0;
    if (!mobile.matches) {
      if (nav.previousSibling !== home) home.parentNode.insertBefore(nav, home.nextSibling);
      nav.style.removeProperty('--site-nav-viewport-gap');
      nav.classList.remove('site-nav-keyboard-open');
      return;
    }
    if (nav.parentNode !== document.body) document.body.appendChild(nav);
    const layoutHeight = document.documentElement.clientHeight;
    const normalScale = viewport && Math.abs(viewport.scale - 1) < 0.02;
    // Fixed positioning uses the layout viewport. Account for any difference
    // when Safari moves/resizes the visible viewport, without chasing pinch zoom.
    const gap = normalScale ? Math.max(0, layoutHeight - viewport.height - viewport.offsetTop) : 0;
    const focused = document.activeElement;
    const editing = !!focused && (focused.matches('textarea, [contenteditable="true"], input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"])') || focused.isContentEditable);
    nav.classList.toggle('site-nav-keyboard-open', !!(editing && normalScale && layoutHeight - viewport.height > 120));
    nav.style.setProperty('--site-nav-viewport-gap', Math.round(gap) + 'px');
  }
  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(sync);
  }
  function settle() {
    schedule();
    // iOS can report the previous viewport during keyboard dismissal or restore.
    window.setTimeout(schedule, 120);
    window.setTimeout(schedule, 350);
  }
  if (mobile.addEventListener) mobile.addEventListener('change', settle);
  else mobile.addListener(settle);
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  window.addEventListener('resize', settle, { passive: true });
  window.addEventListener('orientationchange', settle);
  window.addEventListener('pageshow', settle);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); });
  document.addEventListener('focusin', settle);
  document.addEventListener('focusout', settle);
  // Recheck after an existing account/player dialog releases its scroll lock.
  new MutationObserver(schedule).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sync();
  settle();
})();
