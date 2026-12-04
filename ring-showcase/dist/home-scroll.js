const story = document.querySelector('.home-scroll');
const stage = document.querySelector('.home-stage');
const scenes = [...document.querySelectorAll('.story-scene')];
const canvas = document.querySelector('.sequence-frame');
const context = canvas.getContext('2d');
const frameCount = 210;
const decodedFrames = new Map();
const loadingFrames = new Set();
const failedFrames = new Set();
const maxDecodedFrames = 48;
const maxConcurrentLoads = 6;
let scheduled = false;
let targetFrame = 0;
let previousFrame = 0;
let shownFrame = -1;
let direction = 1;

function framePath(index) {
  return `assets/home-sequence/1_${String(index).padStart(5, '0')}.jpg`;
}

function trimCache() {
  if (decodedFrames.size <= maxDecodedFrames) return;
  const removable = [...decodedFrames.keys()]
    .filter(index => index !== targetFrame && index !== shownFrame)
    .sort((a, b) => Math.abs(b - targetFrame) - Math.abs(a - targetFrame));
  while (decodedFrames.size > maxDecodedFrames && removable.length) {
    const index = removable.shift();
    decodedFrames.get(index).close();
    decodedFrames.delete(index);
  }
}

function drawFrame() {
  if (!context || !canvas.width || !canvas.height || !decodedFrames.size) return;
  let index = targetFrame;
  if (!decodedFrames.has(index)) {
    index = [...decodedFrames.keys()].reduce((best, candidate) =>
      Math.abs(candidate - targetFrame) < Math.abs(best - targetFrame) ? candidate : best);
    // Keep the current image on screen while a distant scroll destination decodes.
    if (shownFrame >= 0 && Math.abs(index - targetFrame) > 16) return;
  }
  if (shownFrame === index) return;
  const bitmap = decodedFrames.get(index);
  const sourceRatio = bitmap.width / bitmap.height;
  const destinationRatio = canvas.width / canvas.height;
  let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height;
  if (sourceRatio > destinationRatio) {
    sw = bitmap.height * destinationRatio;
    sx = (bitmap.width - sw) / 2;
  } else {
    sh = bitmap.width / destinationRatio;
    sy = (bitmap.height - sh) / 2;
  }
  context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  shownFrame = index;
  canvas.dataset.frame = String(index);
}

async function loadFrame(index) {
  loadingFrames.add(index);
  try {
    const response = await fetch(framePath(index), { cache: 'force-cache' });
    if (!response.ok) throw new Error(`Frame ${index}: ${response.status}`);
    const blob = await response.blob();
    const width = Math.min(1080, Math.max(390, Math.ceil(canvas.width)));
    const bitmap = await createImageBitmap(blob, {
      resizeWidth: width,
      resizeHeight: Math.round(width * 1920 / 1080),
      resizeQuality: 'high'
    });
    decodedFrames.set(index, bitmap);
    trimCache();
    requestAnimationFrame(drawFrame);
  } catch (error) {
    failedFrames.add(index);
    console.warn('Sequence frame could not load:', index, error);
  } finally {
    loadingFrames.delete(index);
    requestAnimationFrame(pumpFrames);
  }
}

function pumpFrames() {
  if (!context) return;
  const candidates = [targetFrame];
  for (let offset = 1; offset <= 30; offset++) {
    candidates.push(targetFrame + direction * offset);
    if (offset <= 10) candidates.push(targetFrame - direction * offset);
  }
  for (const index of candidates) {
    if (loadingFrames.size >= maxConcurrentLoads) break;
    if (index < 0 || index >= frameCount || decodedFrames.has(index) || loadingFrames.has(index) || failedFrames.has(index)) continue;
    loadFrame(index);
  }
}

function resizeCanvas() {
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  const width = Math.round(stage.clientWidth * ratio);
  const height = Math.round(stage.clientHeight * ratio);
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
  shownFrame = -1;
  drawFrame();
}

function sequenceIndex(progress) {
  const framesAtScene = [0, 50, 110, 209];
  const segment = Math.min(2, Math.floor(progress));
  const fraction = progress - segment;
  return Math.round(framesAtScene[segment] + (framesAtScene[segment + 1] - framesAtScene[segment]) * fraction);
}

function updateStory() {
  scheduled = false;
  const scrollRange = Math.max(1, story.offsetHeight - window.innerHeight);
  const progress = Math.min(3, Math.max(0, -story.getBoundingClientRect().top / scrollRange * 3));
  const nearest = Math.round(progress);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  stage.dataset.active = String(nearest);

  const nextFrame = sequenceIndex(progress);
  direction = Math.sign(nextFrame - previousFrame) || direction;
  previousFrame = nextFrame;
  targetFrame = nextFrame;
  drawFrame();
  pumpFrames();

  scenes.forEach((scene, index) => {
    const distance = Math.abs(progress - index);
    const opacity = reducedMotion
      ? (index === nearest ? 1 : 0)
      : distance <= 0.35 ? 1 : distance >= 0.5 ? 0 : (0.5 - distance) / 0.15;
    const active = index === nearest;
    scene.style.opacity = String(opacity);
    scene.style.transform = reducedMotion ? 'none' : `translateY(${(index - progress) * 3}%) scale(${1 + distance * 0.018})`;
    scene.classList.toggle('is-visible', opacity > 0);
    scene.classList.toggle('is-active', active);
    scene.setAttribute('aria-hidden', String(!active));
    scene.querySelector('.learn-more').tabIndex = active ? 0 : -1;
  });
}

function queueStoryUpdate() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(updateStory);
}

window.addEventListener('scroll', queueStoryUpdate, { passive: true });
window.addEventListener('resize', () => { resizeCanvas(); queueStoryUpdate(); });
const sectionVideos = document.querySelectorAll('.brand-video-media, .home-sensing-video');
if (sectionVideos.length && 'IntersectionObserver' in window) {
  const videoLoadObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const video = entry.target;
      const source = video.dataset.src;
      if (source && !video.src) {
        video.src = source;
        video.load();
      }
      videoLoadObserver.unobserve(video);
    }
  }, { rootMargin: '700px 0px', threshold: 0 });

  const videoObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const video = entry.target;
      if (entry.isIntersecting) {
        const source = video.dataset.src;
        if (source && !video.src) {
          video.src = source;
          video.load();
        }
        video.play().catch(() => {});
      } else video.pause();
    }
  }, { threshold: 0.1 });
  sectionVideos.forEach(video => {
    videoLoadObserver.observe(video);
    videoObserver.observe(video);
  });
} else {
  sectionVideos.forEach(video => {
    video.src = video.dataset.src;
    video.load();
  });
}
const carousel = document.querySelector('.home-daily-image');
if (carousel) {
  const track = carousel.querySelector('.home-daily-track');
  const panorama = track.querySelector('.home-daily-panorama');
  const snapFractions = [0, 0.5, 0.75, 1];
  const slideCount = snapFractions.length;
  if (panorama) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let activeIndex = 0;
  let autoplayTimer;
  let scrollEndTimer;
  let carouselVisible = false;
  let paused = false;
  let programmaticScroll = false;
  let animationFrame;

  function nearestSlide(scrollLeft, maxScroll) {
    return snapFractions.reduce((nearest, fraction, index) =>
      Math.abs(maxScroll * fraction - scrollLeft) < Math.abs(maxScroll * snapFractions[nearest] - scrollLeft) ? index : nearest,
    0);
  }

  function getBaseMaxScroll() {
    return Math.max(0, panorama.offsetWidth - track.clientWidth);
  }

  function getLoopOffset() {
    return panorama.offsetLeft + panorama.offsetWidth;
  }

  function updateAutoplay() {
    window.clearInterval(autoplayTimer);
    if (!carouselVisible || paused || document.hidden || reducedMotion.matches) return;
    autoplayTimer = window.setTimeout(() => showSlide(activeIndex + 1), 1000);
  }

  function showSlide(index) {
    const nextIndex = (index + slideCount) % slideCount;
    const previousIndex = activeIndex;
    activeIndex = nextIndex;
    window.cancelAnimationFrame(animationFrame);
    animationFrame = undefined;
    programmaticScroll = true;
    track.style.scrollSnapType = 'none';
    const maxScroll = getBaseMaxScroll();
    const forwardLoop = previousIndex === slideCount - 1 && nextIndex === 0;
    const offset = forwardLoop ? getLoopOffset() : maxScroll * snapFractions[nextIndex];
    const wraps = Math.abs(nextIndex - previousIndex) > 1;
    if (reducedMotion.matches || (wraps && !forwardLoop)) {
      track.scrollLeft = offset;
      track.style.scrollSnapType = '';
      finishScroll();
    } else {
      const start = track.scrollLeft;
      const distance = offset - start;
      const duration = Math.abs(distance) / 280 * 1000;
      const startedAt = performance.now();
      const moveLinearly = now => {
        const progress = Math.min(1, (now - startedAt) / duration);
        track.scrollLeft = start + distance * progress;
        if (progress < 1) animationFrame = window.requestAnimationFrame(moveLinearly);
        else {
          animationFrame = undefined;
          track.style.scrollSnapType = '';
          finishScroll();
        }
      };
      animationFrame = window.requestAnimationFrame(moveLinearly);
    }
    window.clearTimeout(scrollEndTimer);
    scrollEndTimer = window.setTimeout(finishScroll, 2200);
    window.clearTimeout(autoplayTimer);
    if (!carouselVisible || paused || document.hidden || reducedMotion.matches) return;
    autoplayTimer = window.setTimeout(() => showSlide(activeIndex + 1), 5000);
  }

  function finishScroll() {
    if (animationFrame) return;
    programmaticScroll = false;
    track.style.scrollSnapType = '';
    if (track.scrollLeft >= getLoopOffset() - 1) {
      track.style.scrollSnapType = 'none';
      track.scrollLeft = 0;
      activeIndex = 0;
      window.requestAnimationFrame(() => { track.style.scrollSnapType = ''; });
      return;
    }
    activeIndex = nearestSlide(track.scrollLeft, Math.max(1, getBaseMaxScroll()));
  }

  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      showSlide(activeIndex + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  function updateFromScroll() {
    const maxScroll = Math.max(1, getBaseMaxScroll());
    activeIndex = nearestSlide(track.scrollLeft, maxScroll);
  }
  track.addEventListener('scroll', () => {
    if (programmaticScroll) {
      window.clearTimeout(scrollEndTimer);
      scrollEndTimer = window.setTimeout(finishScroll, 900);
      return;
    }
    updateFromScroll();
  }, { passive: true });
  track.addEventListener('scrollend', finishScroll);
  function placeSnapPoints() {
    if (!track.querySelector('.home-daily-panorama-copy')) {
      const copy = panorama.cloneNode();
      copy.classList.add('home-daily-panorama-copy');
      copy.alt = '';
      copy.setAttribute('aria-hidden', 'true');
      copy.removeAttribute('id');
      track.append(copy);
    }
    track.querySelectorAll('.home-daily-snap-point').forEach(point => point.remove());
    const maxScroll = getBaseMaxScroll();
    Array.from({ length: slideCount }, (_, index) => {
      const point = document.createElement('span');
      point.className = 'home-daily-snap-point';
      point.setAttribute('aria-hidden', 'true');
      point.style.left = `${maxScroll * snapFractions[index]}px`;
      track.append(point);
    });
    const loopPoint = document.createElement('span');
    loopPoint.className = 'home-daily-snap-point home-daily-loop-point';
    loopPoint.setAttribute('aria-hidden', 'true');
    loopPoint.style.left = `${getLoopOffset()}px`;
    track.append(loopPoint);
  }
  if (panorama.complete) placeSnapPoints();
  else panorama.addEventListener('load', placeSnapPoints, { once: true });
  if ('ResizeObserver' in window) new ResizeObserver(placeSnapPoints).observe(track);
  carousel.addEventListener('focusin', () => { paused = true; updateAutoplay(); });
  carousel.addEventListener('focusout', event => {
    if (!carousel.contains(event.relatedTarget)) { paused = false; updateAutoplay(); }
  });
  document.addEventListener('visibilitychange', updateAutoplay);
  reducedMotion.addEventListener?.('change', updateAutoplay);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      carouselVisible = entry.isIntersecting;
      updateAutoplay();
    }, { threshold: 0.25 }).observe(carousel);
  } else {
    carouselVisible = true;
    updateAutoplay();
  }
  }
}
resizeCanvas();
updateStory();
