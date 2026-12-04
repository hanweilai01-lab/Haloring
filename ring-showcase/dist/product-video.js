(() => {
  const videos = [...document.querySelectorAll('.product-section-video')];
  if (!videos.length) return;

  const visible = new Set();
  const load = video => {
    if (!video.dataset.src) return;
    video.src = video.dataset.src;
    delete video.dataset.src;
    video.load();
  };
  const syncPlayback = video => {
    if (document.hidden || !visible.has(video)) {
      video.pause();
      return;
    }
    load(video);
    video.play().catch(() => {});
  };

  if ('IntersectionObserver' in window) {
    const preloadObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        load(entry.target);
        preloadObserver.unobserve(entry.target);
      }
    }, { rootMargin: '250px 0px' });
    const playbackObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
        syncPlayback(entry.target);
      }
    }, { threshold: 0.1 });
    videos.forEach(video => {
      preloadObserver.observe(video);
      playbackObserver.observe(video);
    });
  } else {
    const update = () => videos.forEach(video => {
      const rect = video.getBoundingClientRect();
      if (rect.top < innerHeight + 250 && rect.bottom > -250) load(video);
      if (rect.top < innerHeight - rect.height * 0.1 && rect.bottom > rect.height * 0.1) visible.add(video);
      else visible.delete(video);
      syncPlayback(video);
    });
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }
  document.addEventListener('visibilitychange', () => videos.forEach(syncPlayback));
})();
