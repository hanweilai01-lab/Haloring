(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion || !('IntersectionObserver' in window)) return;

  const selector = [
    'main :is(h1, h2, h3, p, blockquote, dt, dd, summary):not(.visually-hidden)',
    'main .ai-star-step',
    'main .ai-confirm-step',
    'main .support-categories > div',
    '.product-story :is(h1, h2, h3, p, blockquote, summary):not(.visually-hidden)',
    '.product-story :is(.spec-list > div, .sensor-grid > div, .story-link, .footer-nav a, .footer-nav button, .back-top, .footer-legal button, .footer-legal span)',
    'body > section :is(h1, h2, h3, p, blockquote, dt, dd, summary):not(.visually-hidden)',
    'body > section :is(.home-sensing-link, .home-daily-copy a, .home-purchase-link)',
    '.home-footer :is(h2, p, a, .home-footer-legal span, .home-footer-wordmark)',
    '.brand-continuation :is(h1, h2, h3, p, a)',
    '.brand-footer :is(h2, p, a, .footer-meta span, .footer-wordmark)',
    'main footer:not(.home-footer) :is(a, button)',
    '.site-footer :is(h2, h3, p, a, button, .footer-wordmark)',
    '.ai-footer :is(.ai-footer-meta span, .ai-footer-wordmark)',
    '.support-footer :is(.support-footer-meta span, .support-footer-wordmark)'
  ].join(',');

  const groupedSelector = '.sensor-grid > div, .ai-star-step, .ai-confirm-step, .support-categories > div';
  const candidates = [...document.querySelectorAll(selector)].filter(element => {
    if (element.closest('.story-scene, [aria-hidden="true"], dialog')) return false;
    const group = element.closest(groupedSelector);
    return !group || group === element;
  });

  candidates.forEach(element => {
    element.dataset.scrollReveal = 'pending';
  });

  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const target = entry.target;
      target.dataset.scrollReveal = 'revealing';
      target.addEventListener('animationend', event => {
        if (event.animationName === 'scroll-reveal-in') target.dataset.scrollReveal = 'visible';
      }, { once: true });
      observer.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -7% 0px', threshold: 0.12 });

  candidates.forEach(element => observer.observe(element));
})();
