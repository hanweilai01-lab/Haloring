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
  const slides = [...track.querySelectorAll('.home-daily-slide')];
  const dots = [...carousel.querySelectorAll('.home-daily-dots button')];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let activeIndex = 0;

  slides.forEach((slide, index) => {
    const image = slide.querySelector('img');
    const positionImage = () => {
      slide.scrollLeft = index === 0 ? 0 : Math.max(0, (slide.scrollWidth - slide.clientWidth) / 2);
    };
    if (image.complete) positionImage();
    else image.addEventListener('load', positionImage, { once: true });

    let dragStart;
    let touchStart;
    slide.addEventListener('touchstart', event => {
      const touch = event.touches[0];
      touchStart = { x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    slide.addEventListener('touchend', event => {
      if (!touchStart) return;
      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - touchStart.x;
      const deltaY = touch.clientY - touchStart.y;
      const maxScroll = Math.max(0, slide.scrollWidth - slide.clientWidth);
      if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
        if (deltaX < 0 && slide.scrollLeft >= maxScroll - 3) showSlide(index + 1);
        else if (deltaX > 0 && slide.scrollLeft <= 3) showSlide(index - 1);
      }
      touchStart = undefined;
    }, { passive: true });
    slide.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      dragStart = { x: event.clientX, left: slide.scrollLeft, overflow: 0 };
      slide.setPointerCapture(event.pointerId);
      slide.classList.add('is-dragging');
    });
    slide.addEventListener('pointermove', event => {
      if (!dragStart) return;
      const target = dragStart.left - (event.clientX - dragStart.x);
      const max = Math.max(0, slide.scrollWidth - slide.clientWidth);
      const position = Math.max(0, Math.min(max, target));
      slide.scrollLeft = position;
      dragStart.overflow = target - position;
    });
    slide.addEventListener('pointerup', () => {
      if (dragStart?.overflow > 55) showSlide(index + 1);
      else if (dragStart?.overflow < -55) showSlide(index - 1);
      dragStart = undefined;
      slide.classList.remove('is-dragging');
    });
    const stopDrag = () => { dragStart = undefined; slide.classList.remove('is-dragging'); };
    slide.addEventListener('pointercancel', stopDrag);
    slide.addEventListener('lostpointercapture', stopDrag);
  });

  function showSlide(index) {
    activeIndex = (index + dots.length) % dots.length;
    track.scrollTo({ left: activeIndex * track.clientWidth, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
    dots.forEach((dot, position) => {
      dot.classList.toggle('is-active', position === activeIndex);
      if (position === activeIndex) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  }

  carousel.querySelector('.home-daily-prev').addEventListener('click', () => showSlide(activeIndex - 1));
  carousel.querySelector('.home-daily-next').addEventListener('click', () => showSlide(activeIndex + 1));
  dots.forEach((dot, index) => dot.addEventListener('click', () => showSlide(index)));
  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      showSlide(activeIndex + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  track.addEventListener('scroll', () => {
    const index = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    if (index !== activeIndex) {
      activeIndex = index;
      dots.forEach((dot, position) => {
        dot.classList.toggle('is-active', position === index);
        if (position === index) dot.setAttribute('aria-current', 'true');
        else dot.removeAttribute('aria-current');
      });
    }
  }, { passive: true });
}
resizeCanvas();
updateStory();
