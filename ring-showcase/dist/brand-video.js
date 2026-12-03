(() => {
  const videos = [...document.querySelectorAll('.brand-story video')];
  if (!videos.length) return;

  const visibleVideos = new Set();
  const loadVideo = video => {
    if (!video.dataset.src) return;
    video.src = video.dataset.src;
    delete video.dataset.src;
    video.load();
  };
  const updatePlayback = video => {
    if (document.hidden || !visibleVideos.has(video)) return video.pause();
    loadVideo(video);
    video.play().catch(() => {});
  };

  const preloadObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      loadVideo(entry.target);
      preloadObserver.unobserve(entry.target);
    });
  }, { rootMargin: '250px 0px' });

  const playbackObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) visibleVideos.add(entry.target);
      else visibleVideos.delete(entry.target);
      updatePlayback(entry.target);
    });
  }, { threshold: 0.1 });

  videos.forEach(video => {
    if (video.classList.contains('belief-video')) {
      video.addEventListener('loadeddata', () => video.classList.add('is-ready'), { once: true });
      preloadObserver.observe(video);
    }
    playbackObserver.observe(video);
  });
  document.addEventListener('visibilitychange', () => videos.forEach(updatePlayback));
})();
