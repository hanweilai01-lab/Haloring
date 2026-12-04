import * as THREE from './assets/three.module.js';
import { loadRadianceHDR } from './hdr-loader.js';
import { loadProductGLB } from './simple-glb-loader.js?v=surface-uv-2';
import { readTexture, writeTexture } from './texture-store.js';
import { ModelContactShadow } from './model-contact-shadow.js?v=3';

const $ = (selector) => document.querySelector(selector);
const host = $('#products');
const styleNames = ['戒指一', '戒指二', '戒指三', '智能戒指'];
const mobileStyleLabels = ['曜金', '雾银', '暮玫', '月瓷'];
const metalNames = ['黄金', '白金', '玫瑰金'];
const metalColors = [0xe9c98a, 0xd9dce0, 0xca9786];
const ringVariants = [
  { file: 'HALORING_Ring_Brushed_Gold.glb', color: metalColors[0], material: 0, normalGain: 2 },
  { file: 'HALORING_Ring_Brushed_Silver.glb', color: metalColors[1], material: 1, normalGain: 2 },
  { file: 'HALORING_Ring_Brushed_Deep_Rose_v2.glb', color: metalColors[2], material: 2, normalGain: 2 },
  { file: 'HALORING_Ring_White_Ceramic.glb', color: 0xf0efeb, material: 1, ceramic: true },
];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const sceneStart = performance.now();
const clamp01 = (value) => Math.min(1, Math.max(0, value));
const ease = (value) => 1 - Math.pow(1 - value, 3);
const carouselEase = (value, phase) => {
  if (phase === 'start') return -0.65 * value ** 3 + 1.3 * value ** 2 + 0.35 * value;
  if (phase === 'end') return value + value ** 2 - value ** 3;
  if (phase === 'cruise') return value;
  return ease(value);
};

window.addEventListener('error', (event) => {
  if (event.message?.startsWith('ResizeObserver loop')) return;
  const hint = $('#hint');
  if (hint) hint.textContent = '3D 渲染错误：' + event.message;
});

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.setSize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = false;
renderer.domElement.setAttribute('aria-label', '四枚等大金属戒指的旋转展示');
host.replaceChildren(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f7f2e9');
const camera = new THREE.PerspectiveCamera(29, 1, 0.1, 80);
camera.position.set(0, 1.42, 8.5);
camera.lookAt(0, 0.55, 0);

// Studio highlights supplement the HDR environment's metal reflections.
const hemiLight = new THREE.HemisphereLight(0xffffff, 0x817d78, 0.35);
scene.add(hemiLight);
const ambientLight = new THREE.AmbientLight(0xffffff, 0.06);
scene.add(ambientLight);
const keyLight = new THREE.DirectionalLight(0xfff8ed, 3.2);
keyLight.position.set(-4.0, 5.2, 3.6);
keyLight.target.position.set(0, 0, 0);
scene.add(keyLight, keyLight.target);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshBasicMaterial({ color: 0xf7f2e9, toneMapped: false }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.025;
scene.add(floor);
const modelShadow = new ModelContactShadow(scene, floor.position.y);
loadRadianceHDR('./assets/story_studio_04_1k.hdr')
  .then((environment) => { scene.environment = environment; })
  .catch((error) => { console.error(error); });

const shadowSample = new THREE.Vector3();

function setShadowSource(group, mesh) {
  const positions = mesh.geometry.getAttribute('position');
  const samples = [];
  const step = Math.max(1, Math.floor(positions.count / 700));
  for (let index = 0; index < positions.count; index += step) {
    samples.push(new THREE.Vector3().fromBufferAttribute(positions, index));
  }
  group.userData.shadowSource = { mesh, samples };
  modelShadow.setSource(group, mesh);
}

function groundRing(group) {
  const source = group.userData.shadowSource;
  if (!source) return;
  source.mesh.updateWorldMatrix(true, false);
  let lowest = Infinity;
  for (const point of source.samples) {
    shadowSample.copy(point).applyMatrix4(source.mesh.matrixWorld);
    lowest = Math.min(lowest, shadowSample.y);
  }
  group.position.y += floor.position.y + 0.008 - lowest;
}

function makeBandGeometries() {
  const segments = 160;
  const crossSegments = 32;
  const radius = 0.74;
  const radialHalf = 0.036;
  const depthHalf = 0.067;
  const positions = [];
  const uvs = [];
  const outer = [];
  const inner = [];
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    for (let j = 0; j <= crossSegments; j++) {
      const phi = (j / crossSegments) * Math.PI * 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const roundedC = Math.sign(c) * Math.pow(Math.abs(c), 0.34);
      const roundedS = Math.sign(s) * Math.pow(Math.abs(s), 0.34);
      const radial = radius + radialHalf * roundedC;
      positions.push(
        radial * Math.cos(theta),
        radial * Math.sin(theta),
        depthHalf * roundedS,
      );
      uvs.push(i / segments, j / crossSegments);
    }
  }
  const row = crossSegments + 1;
  for (let j = 0; j < crossSegments; j++) {
    const indices = Math.cos(((j + 0.5) / crossSegments) * Math.PI * 2) < -0.58
      ? inner : outer;
    for (let i = 0; i < segments; i++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const makePart = (indices) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  };
  return { outer: makePart(outer), inner: makePart(inner) };
}

const bandGeometries = makeBandGeometries();
const rimGeometry = new THREE.TorusGeometry(0.757, 0.0025, 4, 160);
const recessGeometry = new THREE.CircleGeometry(0.047, 20);
const plateGeometry = new THREE.CircleGeometry(0.038, 20);
const slotGeometry = new THREE.BoxGeometry(0.055, 0.005, 0.0015);
const outward = new THREE.Vector3(0, 0, 1);
const darkScrew = new THREE.MeshStandardMaterial({
  color: 0x806749,
  metalness: 0.7,
  roughness: 0.34,
});

function makeRing(index) {
  const group = new THREE.Group();
  const product = new THREE.Group();
  const bodyOuter = new THREE.MeshPhysicalMaterial({
    color: metalColors[0],
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 0.2,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.5,
  });
  const bodyInner = bodyOuter.clone();
  bodyInner.color.multiplyScalar(0.95);
  bodyInner.metalness = 0.72;
  bodyInner.roughness = 0.24;
  const rimMetal = bodyOuter.clone();
  rimMetal.color.multiplyScalar(1.12);
  const screwMetal = bodyOuter.clone();
  screwMetal.roughness = 0.24;
  const recessMetal = darkScrew.clone();
  const metalMaterials = [bodyOuter, bodyInner, rimMetal, screwMetal];
  const allMaterials = [...metalMaterials, recessMetal];
  product.rotation.order = 'ZYX';

  const band = new THREE.Mesh(bandGeometries.outer, bodyOuter);
  band.castShadow = true;
  band.receiveShadow = true;
  product.add(band);
  const innerPivot = new THREE.Group();
  const innerBand = new THREE.Mesh(bandGeometries.inner, bodyInner);
  innerBand.castShadow = true;
  innerBand.receiveShadow = true;
  innerPivot.add(innerBand);
  for (const theta of [0.45, 0.62]) {
    const radial = new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0);
    const mark = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), recessMetal);
    mark.position.copy(radial).multiplyScalar(0.703);
    mark.quaternion.setFromUnitVectors(outward, radial.clone().negate());
    innerPivot.add(mark);
  }
  product.add(innerPivot);
  for (const z of [-0.066, 0.066]) {
    const rim = new THREE.Mesh(rimGeometry, rimMetal);
    rim.position.z = z;
    product.add(rim);
  }
  for (let i = 0; i < 8; i++) {
    const theta = (i / 8) * Math.PI * 2 + 0.12;
    const radial = new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0);
    const screw = new THREE.Group();
    screw.position.copy(radial).multiplyScalar(0.776);
    screw.quaternion.setFromUnitVectors(outward, radial);
    const recess = new THREE.Mesh(recessGeometry, recessMetal);
    const plate = new THREE.Mesh(plateGeometry, screwMetal);
    const slot = new THREE.Mesh(slotGeometry, recessMetal);
    plate.position.z = 0.0015;
    slot.position.z = 0.003;
    slot.rotation.z = (i % 3) * 0.45;
    screw.add(recess, plate, slot);
    product.add(screw);
  }
  product.traverse((object) => {
    if (object.isMesh) object.userData.selectIndex = index;
  });
  group.add(product);
  scene.add(group);

  group.userData = { product, metalMaterials, allMaterials, innerPivot, shadowCasters: [band, innerBand], selectIndex: index };
  setShadowSource(group, band);
  installSolidFade(group);
  return group;
}

// Fade the rendered color while retaining opaque depth. Transparent metal
// would reveal the liner and sensors through the outer shell during a switch.
function installSolidFade(group) {
  const fade = { value: 1 };
  group.userData.fade = fade;
  for (const material of group.userData.allMaterials) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.ringFade = fade;
      shader.fragmentShader = `uniform float ringFade;\n${shader.fragmentShader}`.replace(
        '#include <dithering_fragment>',
        '#include <dithering_fragment>\n gl_FragColor.rgb = mix(vec3(0.94902, 0.94118, 0.94118), gl_FragColor.rgb, ringFade);',
      );
    };
    material.customProgramCacheKey = () => 'solid-ring-fade-v1';
  }
}

const rings = styleNames.map((_, index) => makeRing(index));
let productsReady = false;
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let tuning = {
  reflection: 27,
  metalness: 100,
  roughness: 53,
  light: 42,
  shadow: 100,
  spacing: 28,
  focus: 130,
  speed: 0,
};
try {
  tuning = { ...tuning, ...JSON.parse(localStorage.getItem('ring-tuning-v2') || '{}') };
} catch {
  // Rendering does not require storage access.
}
const surfaceDefaults = [
  { finish: 'custom', strength: 42, normalStrength: 220, scale: 3, outerColor: null, innerColor: '#e9c98a', innerRotation: -45 },
  { finish: 'custom', strength: 42, normalStrength: 220, scale: 3, outerColor: null, innerColor: null, innerRotation: -45 },
  { finish: 'custom', strength: 42, normalStrength: 220, scale: 3, outerColor: null, innerColor: '#af7f6e', innerRotation: -45 },
  { finish: 'smooth', strength: 82, normalStrength: 117, scale: 3, outerColor: null, innerColor: '#d9dce0', innerRotation: -45 },
];
let surfaceSettings = surfaceDefaults.map((setting) => ({ ...setting }));
try {
  const saved = JSON.parse(localStorage.getItem('ring-surface-v4') || '[]');
  if (Array.isArray(saved)) surfaceSettings = surfaceSettings.map((setting, index) => ({
    finish: ['smooth', 'brushed', 'satin', 'custom'].includes(saved[index]?.finish) ? saved[index].finish : setting.finish,
    strength: THREE.MathUtils.clamp(Number(saved[index]?.strength ?? setting.strength), 0, 100),
    normalStrength: THREE.MathUtils.clamp(Number(saved[index]?.normalStrength ?? setting.normalStrength), 0, 300),
    scale: THREE.MathUtils.clamp(Number(saved[index]?.scale ?? setting.scale), 1, 8),
    outerColor: /^#[0-9a-f]{6}$/i.test(saved[index]?.outerColor) ? saved[index].outerColor : null,
    innerColor: /^#[0-9a-f]{6}$/i.test(saved[index]?.innerColor) ? saved[index].innerColor : null,
    innerRotation: THREE.MathUtils.clamp(Number(saved[index]?.innerRotation ?? setting.innerRotation), -180, 180),
  }));
} catch {
  // Keep the default finishes if storage is unavailable.
}
const customSurfaceCanvases = new Array(rings.length).fill(null);
const customSurfaceSources = new Array(rings.length).fill(null);
const customSurfaceModes = new Array(rings.length).fill('auto');
const customSurfaceKinds = new Array(rings.length).fill(null);
const customSurfaceNames = new Array(rings.length).fill(null);
const customNormalDirectX = new Array(rings.length).fill(false);
const surfaceTextures = new Array(rings.length).fill(null);
const surfaceTextureKinds = new Array(rings.length).fill(null);
const textureWriteQueues = rings.map(() => Promise.resolve());

function persistTexture(index) {
  const source = customSurfaceSources[index];
  if (!source) return;
  const record = {
    name: customSurfaceNames[index], mode: customSurfaceModes[index],
    directX: customNormalDirectX[index],
  };
  $('#texture-storage-status').textContent = '正在保存贴图…';
  textureWriteQueues[index] = textureWriteQueues[index].catch(() => {}).then(async () => {
    record.blob = await new Promise((resolve, reject) => source.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('贴图编码失败')), 'image/png'));
    await writeTexture(ringVariants[index].file, record);
  });
  textureWriteQueues[index].then(() => {
    $('#texture-storage-status').textContent = '贴图已保存在此浏览器，刷新后自动恢复。';
  }, (error) => {
    console.error('贴图保存失败', error);
    $('#texture-storage-status').textContent = '本地保存失败，当前仍可预览；请暂时不要刷新页面。';
  });
}

async function restoreTextures() {
  await Promise.all(rings.map(async (_, index) => {
    try {
      const record = await readTexture(ringVariants[index].file);
      if (!record || customSurfaceSources[index]) return;
      const bitmap = await createImageBitmap(record.blob);
      if (customSurfaceSources[index]) { bitmap.close(); return; }
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close();
      customSurfaceSources[index] = canvas;
      customSurfaceNames[index] = record.name;
      customSurfaceModes[index] = record.mode;
      customNormalDirectX[index] = record.directX;
      prepareCustomSurface(index);
      applySurfaceTexture(index);
      applyLighting();
      refreshSurfaceControls();
    } catch (error) {
      console.error('贴图恢复失败', error);
      $('#texture-storage-status').textContent = '未能读取本地贴图，请检查浏览器存储权限。';
    }
  }));
}

async function loadBundledTexture() {
  if ([0, 1, 2].every(index => customSurfaceSources[index])) return;
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('内置法线贴图加载失败'));
      image.src = new URL('./assets/ring-brushed-normal.png', import.meta.url).href;
    });
    const source = document.createElement('canvas');
    source.width = image.naturalWidth;
    source.height = image.naturalHeight;
    source.getContext('2d').drawImage(image, 0, 0);
    for (const index of [0, 1, 2]) {
      if (customSurfaceSources[index]) continue;
      customSurfaceSources[index] = source;
      customSurfaceNames[index] = '04_Normal_DirectX.png';
      customSurfaceModes[index] = 'normal';
      customNormalDirectX[index] = true;
      prepareCustomSurface(index);
    }
    refreshSurfaceControls();
  } catch (error) {
    console.error(error);
    for (const index of [0, 1, 2]) {
      if (!customSurfaceSources[index]) surfaceSettings[index].finish = 'brushed';
    }
  }
}

function makeSurfaceCanvas(finish) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const context = canvas.getContext('2d');
  const pixels = context.createImageData(512, 512);
  let seed = finish === 'brushed' ? 845101 : 204381;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const lineLevels = Array.from({ length: 512 }, () => random());
  for (let y = 0; y < 512; y++) {
    const line = lineLevels[y];
    for (let x = 0; x < 512; x++) {
      const grain = random();
      const value = finish === 'brushed'
        ? 190 + 49 * line + 13 * grain
        : 185 + 66 * grain;
      const offset = (y * 512 + x) * 4;
      pixels.data[offset] = value;
      pixels.data[offset + 1] = value;
      pixels.data[offset + 2] = value;
      pixels.data[offset + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}
const generatedSurfaceCanvases = {
  brushed: makeSurfaceCanvas('brushed'),
  satin: makeSurfaceCanvas('satin'),
};

function prepareCustomSurface(index) {
  const source = customSurfaceSources[index];
  if (!source) return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const context = canvas.getContext('2d');
  context.drawImage(source, 0, 0);
  const pixels = context.getImageData(0, 0, 512, 512);
  let normalPixels = 0;
  let samples = 0;
  for (let i = 0; i < pixels.data.length; i += 256) {
    const red = pixels.data[i];
    const green = pixels.data[i + 1];
    const blue = pixels.data[i + 2];
    if (blue > 150 && blue > red + 25 && blue > green + 20) normalPixels++;
    samples++;
  }
  const kind = customSurfaceModes[index] === 'auto'
    ? (normalPixels / samples > 0.55 ? 'normal' : 'height')
    : customSurfaceModes[index];
  if (kind === 'height') {
    for (let i = 0; i < pixels.data.length; i += 4) {
      const gray = pixels.data[i] * 0.2126 + pixels.data[i + 1] * 0.7152 + pixels.data[i + 2] * 0.0722;
      const value = THREE.MathUtils.clamp(128 + (gray - 128) * 1.4, 0, 255);
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
    }
    context.putImageData(pixels, 0, 0);
  }
  customSurfaceCanvases[index] = canvas;
  customSurfaceKinds[index] = kind;
}

function normalStrengthFor(strength) {
  return strength / 100;
}

function applySurfaceTexture(index) {
  const group = rings[index];
  const material = group.userData.metalMaterials[0];
  const setting = surfaceSettings[index];
  const canvas = setting.finish === 'custom'
    ? customSurfaceCanvases[index]
    : generatedSurfaceCanvases[setting.finish] || null;
  const textureKind = setting.finish === 'custom' ? canvas : setting.finish;
  if (surfaceTextureKinds[index] !== textureKind) {
    surfaceTextures[index]?.dispose();
    surfaceTextures[index] = canvas ? new THREE.CanvasTexture(canvas) : null;
    surfaceTextureKinds[index] = textureKind;
    if (surfaceTextures[index]) {
      surfaceTextures[index].wrapS = THREE.RepeatWrapping;
      surfaceTextures[index].wrapT = THREE.RepeatWrapping;
      surfaceTextures[index].anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    }
  }
  const isNormal = setting.finish === 'custom' && customSurfaceKinds[index] === 'normal';
  const texture = (isNormal ? setting.normalStrength : setting.strength) > 0 ? surfaceTextures[index] : null;
  if (texture) {
    texture.repeat.set(setting.scale, 1);
  }
  const bumpMap = isNormal ? null : texture;
  const normalMap = isNormal ? texture : null;
  const roughnessMap = setting.finish === 'custom' && !isNormal ? texture : null;
  const mapChanged = material.bumpMap !== bumpMap || material.normalMap !== normalMap ||
    material.roughnessMap !== roughnessMap;
  material.bumpMap = bumpMap;
  // The generated brushed fallback is a height map, so it needs a stronger
  // displacement than the bundled normal map to remain visible on Cloudflare
  // deployments where a static asset may be absent or served from a rewritten path.
  material.bumpScale = (setting.finish === 'custom' ? 0.06 : setting.finish === 'brushed' ? 0.32 : 0.006)
    * setting.strength / 100;
  material.normalMap = normalMap;
  // Compensate the gold/silver shells so their uploaded surface detail is clearer.
  // Keep the user control proportional, including a fully flat result at zero.
  const normalStrength = normalStrengthFor(setting.normalStrength) * (ringVariants[index].normalGain || 1);
  material.normalScale.set(normalStrength, normalStrength * (customNormalDirectX[index] ? -1 : 1));
  material.roughnessMap = roughnessMap;
  material.anisotropy = setting.finish === 'brushed' ? 0.35 * setting.strength / 100 : 0;
  material.anisotropyRotation = Math.PI / 2;
  if (mapChanged) material.needsUpdate = true;
}

function saveSurfaceSettings() {
  try {
    localStorage.setItem('ring-surface-v4', JSON.stringify(surfaceSettings));
  } catch {}
}

function refreshSurfaceControls() {
  const setting = surfaceSettings[selected];
  $('#surface-ring-name').textContent = styleNames[selected];
  document.querySelectorAll('[data-surface-ring]').forEach((button) => {
    button.setAttribute('aria-pressed', String(Number(button.dataset.surfaceRing) === selected));
  });
  $('#outer-color').value = setting.outerColor || '#' + new THREE.Color(metalColors[materialIndex]).getHexString();
  $('#inner-color').value = setting.innerColor || (rings[selected].userData.productRing
    ? '#b7b9bc' : '#' + new THREE.Color(metalColors[materialIndex]).multiplyScalar(0.95).getHexString());
  $('#inner-rotation').value = setting.innerRotation;
  $('#inner-rotation').nextElementSibling.value = `${setting.innerRotation}°`;
  document.querySelectorAll('[data-finish]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.finish === setting.finish));
  });
  const activeNormal = setting.finish === 'custom' && customSurfaceKinds[selected] === 'normal';
  $('#texture-strength').max = activeNormal ? 300 : 100;
  $('#texture-strength').value = activeNormal ? setting.normalStrength : setting.strength;
  $('#texture-strength-label').textContent = activeNormal ? '法线强度' : '纹理强度';
  $('#texture-strength').nextElementSibling.value = activeNormal
    ? `${setting.normalStrength}%`
    : `${setting.strength}%`;
  $('#texture-scale').value = setting.scale;
  $('#texture-scale').nextElementSibling.value = `${setting.scale}×`;
  $('#texture-type').value = customSurfaceModes[selected];
  $('#texture-upload-button').textContent = customSurfaceNames[selected] ? '更换外圈纹理图片' : '上传外圈纹理图片';
  $('#texture-apply-all').hidden = !customSurfaceSources[selected];
  $('#texture-status').textContent = customSurfaceNames[selected]
    ? `${customSurfaceNames[selected]} · ${customSurfaceKinds[selected] === 'normal'
      ? `法线贴图${customNormalDirectX[selected] ? ' · DirectX Y反转' : ''}` : '灰度凹凸图'}` +
      (setting.finish === 'custom' ? '' : ' · 未启用') +
      ((activeNormal ? setting.normalStrength : setting.strength) === 0 ? ' · 强度为 0%' : '')
    : '尚未上传贴图';
}

function applyInnerRotation(index) {
  if (rings[index].userData.innerPivot) {
    rings[index].userData.innerPivot.rotation.z = THREE.MathUtils.degToRad(surfaceSettings[index].innerRotation);
  }
}

for (const [key, elementId] of [['outerColor', 'outer-color'], ['innerColor', 'inner-color']]) {
  $('#' + elementId).addEventListener('input', (event) => {
    surfaceSettings[selected][key] = event.target.value;
    updateSurfaceColor(displayedColor);
    saveSurfaceSettings();
    $('#selection').textContent = '当前选择：' + styleNames[selected] + ' · ' +
      (surfaceSettings[selected].outerColor ? '自定义色' : metalNames[materialIndex]);
  });
}
$('#reset-colors').onclick = () => {
  surfaceSettings[selected].outerColor = null;
  surfaceSettings[selected].innerColor = null;
  updateSurfaceColor(displayedColor);
  saveSurfaceSettings();
  refreshSurfaceControls();
  refresh();
};
$('#inner-rotation').addEventListener('input', (event) => {
  surfaceSettings[selected].innerRotation = Number(event.target.value);
  applyInnerRotation(selected);
  saveSurfaceSettings();
  event.target.nextElementSibling.value = `${event.target.value}°`;
});

document.querySelectorAll('[data-finish]').forEach((button) => {
  button.onclick = () => {
    if (button.dataset.finish === 'custom' && !customSurfaceCanvases[selected]) {
      $('#texture-upload').click();
      return;
    }
    surfaceSettings[selected].finish = button.dataset.finish;
    applySurfaceTexture(selected);
    applyLighting();
    saveSurfaceSettings();
    refreshSurfaceControls();
  };
});
for (const [key, elementId] of [['strength', 'texture-strength'], ['scale', 'texture-scale']]) {
  $('#' + elementId).addEventListener('input', (event) => {
    const activeNormal = surfaceSettings[selected].finish === 'custom' && customSurfaceKinds[selected] === 'normal';
    surfaceSettings[selected][key === 'strength' && activeNormal ? 'normalStrength' : key] = Number(event.target.value);
    applySurfaceTexture(selected);
    applyLighting();
    saveSurfaceSettings();
    refreshSurfaceControls();
  });
}
$('#texture-upload-button').onclick = () => $('#texture-upload').click();
$('#texture-apply-all').addEventListener('click', () => {
  const sourceIndex = selected;
  const source = customSurfaceSources[sourceIndex];
  if (!source) return;

  for (let index = 0; index < rings.length; index++) {
    if (index === sourceIndex) continue;
    customSurfaceSources[index] = source;
    customSurfaceModes[index] = customSurfaceModes[sourceIndex];
    customSurfaceNames[index] = customSurfaceNames[sourceIndex];
    customNormalDirectX[index] = customNormalDirectX[sourceIndex];
    prepareCustomSurface(index);
    surfaceSettings[index].finish = 'custom';
    if (customSurfaceKinds[index] === 'normal') {
      if (surfaceSettings[index].normalStrength < 40) surfaceSettings[index].normalStrength = 160;
    } else if (surfaceSettings[index].strength < 40) {
      surfaceSettings[index].strength = 60;
    }
    applySurfaceTexture(index);
    persistTexture(index);
  }
  applyLighting();
  saveSurfaceSettings();
  refreshSurfaceControls();
});
document.querySelectorAll('[data-surface-ring]').forEach((button) => {
  button.addEventListener('click', () => selectRing(Number(button.dataset.surfaceRing)));
});
$('#texture-type').addEventListener('change', (event) => {
  customSurfaceModes[selected] = event.target.value;
  if (customSurfaceSources[selected]) {
    prepareCustomSurface(selected);
    surfaceSettings[selected].finish = 'custom';
    applySurfaceTexture(selected);
    applyLighting();
    persistTexture(selected);
    saveSurfaceSettings();
  }
  refreshSurfaceControls();
});
$('#texture-upload').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const targetIndex = selected;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const context = canvas.getContext('2d');
    context.fillStyle = '#c8c8c8';
    context.fillRect(0, 0, 512, 512);
    const scale = Math.max(512 / bitmap.width, 512 / bitmap.height);
    context.drawImage(bitmap, (512 - bitmap.width * scale) / 2, (512 - bitmap.height * scale) / 2,
      bitmap.width * scale, bitmap.height * scale);
    bitmap.close();
    customSurfaceSources[targetIndex] = canvas;
    customSurfaceNames[targetIndex] = file.name;
    customNormalDirectX[targetIndex] = /directx|(?:^|[_\-.])dx(?:[_\-.]|$)/i.test(file.name);
    prepareCustomSurface(targetIndex);
    surfaceSettings[targetIndex].finish = 'custom';
    if (customSurfaceKinds[targetIndex] === 'normal') {
      if (surfaceSettings[targetIndex].normalStrength < 40) surfaceSettings[targetIndex].normalStrength = 160;
    } else if (surfaceSettings[targetIndex].strength < 40) {
      surfaceSettings[targetIndex].strength = 60;
    }
    applySurfaceTexture(targetIndex);
    applyLighting();
    saveSurfaceSettings();
    persistTexture(targetIndex);
    if (targetIndex === selected) refreshSurfaceControls();
  } catch (error) {
    console.error('外圈纹理图片读取失败', error);
    $('#texture-status').textContent = '图片读取失败，请上传 PNG、JPG 或 WebP 图片';
  }
  event.target.value = '';
});
let selected = 0;
let materialIndex = 0;
let mode = 'style';
let zoom = 0;
let zoomAnimation = null;
let poseAnimation = null;
let carouselTarget = null;
let pendingMode = null;
let colorAnimation = null;
let displayedColor = new THREE.Color(metalColors[0]);

function poseFor(index, active) {
  const distance = (index - active + rings.length) % rings.length;
  const spread = Number(tuning.spacing) / 28;
  if (distance === 0) {
    return { x: 0, y: 0.85, z: 2.22, rx: 0.08, ry: 0.90, rz: -0.40, opacity: 1 };
  }
  if (distance === 1) {
    return { x: 1.94 * spread, y: 0.68, z: -0.86, rx: 0.08, ry: -1.26, rz: -0.52, opacity: 1 };
  }
  if (distance === rings.length - 1) {
    return { x: -1.94 * spread, y: 0.68, z: -0.86, rx: 0.08, ry: 1.26, rz: 0.52, opacity: 1 };
  }
  return { x: 0, y: 0.68, z: -2.5, rx: 0.08, ry: 1.45, rz: 0, opacity: 0 };
}

let poses = rings.map((_, index) => poseFor(index, selected));
const mixPose = (from, to, amount) => {
  const result = {};
  for (const key of Object.keys(from)) result[key] = THREE.MathUtils.lerp(from[key], to[key], amount);
  return result;
};

function updateSurfaceColor(color) {
  for (const group of rings) {
    const [outer, inner, rim, screw] = group.userData.metalMaterials;
    const setting = surfaceSettings[group.userData.selectIndex];
    const finish = setting.outerColor
      ? new THREE.Color(setting.outerColor)
      : group.userData.productRing && group.userData.selectIndex !== selected
        ? new THREE.Color(ringVariants[group.userData.selectIndex].color) : color;
    if (group.userData.productRing) {
      outer.color.copy(finish).multiplyScalar(group.userData.ceramic ? 1 : 0.94);
      inner.color.set(setting.innerColor || 0xb7b9bc);
      rim.color.copy(finish).multiplyScalar(group.userData.ceramic ? 0.92 : 1.07);
      continue;
    }
    outer.color.copy(finish);
    if (setting.innerColor) inner.color.set(setting.innerColor);
    else inner.color.copy(finish).multiplyScalar(0.95);
    rim.color.copy(finish).multiplyScalar(1.1);
    screw.color.copy(finish).multiplyScalar(0.93);
  }
}

async function installProductRing(index) {
  const variant = ringVariants[index];
  const materials = {
    shell: new THREE.MeshPhysicalMaterial({ color: variant.color, metalness: variant.ceramic ? 0.08 : 0.96, roughness: variant.ceramic ? 0.24 : 0.18, clearcoat: variant.ceramic ? 0.55 : 0.2, clearcoatRoughness: 0.1 }),
    liner: new THREE.MeshStandardMaterial({ color: 0xb7b9bc, metalness: 0.72, roughness: 0.26 }),
    bond: new THREE.MeshStandardMaterial({ color: 0x353738, metalness: 0.26, roughness: 0.57 }),
    rim: new THREE.MeshStandardMaterial({ color: variant.color, metalness: 0.91, roughness: 0.14 }),
    insulator: new THREE.MeshStandardMaterial({ color: 0x202124, metalness: 0.05, roughness: 0.68 }),
    carrier: new THREE.MeshStandardMaterial({ color: 0x77777a, metalness: 0.7, roughness: 0.3 }),
    contact: new THREE.MeshStandardMaterial({ color: 0xc3a264, metalness: 0.86, roughness: 0.22 }),
    engraving: new THREE.MeshStandardMaterial({ color: 0x55514e, metalness: 0.48, roughness: 0.38 }),
    windowEdge: new THREE.MeshStandardMaterial({ color: 0x303936, metalness: 0.58, roughness: 0.29 }),
  };
  // The seven inner sensors follow the reference from left to right.
  const windowColors = [0x1d2926, 0x587064, 0xe4e9e6, 0xf2efdf, 0xe4e9e6, 0x587064, 0x1d2926];
  windowColors.forEach((color, index) => {
    const pale = index >= 2 && index <= 4;
    materials[`windowFace${index + 1}`] = new THREE.MeshPhysicalMaterial({
      color,
      metalness: pale ? 0.24 : 0.18,
      roughness: pale ? 0.18 : 0.27,
      clearcoat: pale ? 0.6 : 0.5,
      clearcoatRoughness: 0.12,
      emissive: pale ? color : 0x000000,
      emissiveIntensity: pale ? 0.06 : 0,
    });
  });
  const materialForPart = (name) => {
    if (name.includes('CeramicOuterShell')) return materials.shell;
    if (name.includes('ComfortLiner')) return materials.liner;
    if (name.includes('Bondline')) return materials.bond;
    if (name.includes('PolishedEdge')) return materials.rim;
    if (name.includes('Insulator')) return materials.insulator;
    if (name.includes('Carrier')) return materials.carrier;
    if (name.includes('GoldContact')) return materials.contact;
    if (name.includes('Engraving')) return materials.engraving;
    if (name.includes('InnerWindow') && name.includes('Edge')) return materials.windowEdge;
    const windowFace = name.match(/InnerWindow_(\d+)_Face/);
    if (windowFace) return materials[`windowFace${Number(windowFace[1])}`] || materials.windowFace1;
    return materials.shell;
  };
  try {
    const model = await loadProductGLB(`./assets/${variant.file}`, materialForPart);
    const aligned = new THREE.Group();
    aligned.rotation.x = Math.PI / 2; // Undo the file's upright export pose.
    aligned.add(model);
    aligned.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(aligned);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = 1.55 / Math.max(size.x, size.y);
    aligned.scale.setScalar(scale);
    aligned.position.copy(center).multiplyScalar(-scale);

    const ring = rings[index];
    for (const material of ring.userData.allMaterials) material.dispose();
    ring.userData.product.clear();
    ring.userData.product.add(aligned);
    const meshes = [];
    aligned.traverse((object) => {
      if (object.isMesh) {
        object.userData.selectIndex = index;
        meshes.push(object);
      }
    });
    const innerPivot = new THREE.Group();
    const modelRoot = model.children[0];
    modelRoot.add(innerPivot);
    aligned.updateWorldMatrix(true, true);
    for (const mesh of meshes) {
      if (!mesh.name.includes('CeramicOuterShell') && !mesh.name.includes('PolishedEdge')) {
        innerPivot.attach(mesh);
      }
    }
    ring.userData.metalMaterials = [materials.shell, materials.liner, materials.rim, materials.contact];
    ring.userData.allMaterials = Object.values(materials);
    installSolidFade(ring);
    ring.userData.innerPivot = innerPivot;
    ring.userData.shadowCasters = meshes;
    setShadowSource(ring, meshes.find((mesh) => mesh.name.includes('CeramicOuterShell')));
    ring.userData.productRing = true;
    ring.userData.ceramic = Boolean(variant.ceramic);
    applyInnerRotation(index);
    applyLighting();
    applySurfaceTexture(index);
    updateSurfaceColor(displayedColor);
    refreshSurfaceControls();
  } catch (error) {
    for (const material of Object.values(materials)) material.dispose();
    console.error(error);
  }
}

function applyLighting() {
  scene.environmentIntensity = 0.9 + Number(tuning.reflection) / 100 * 0.55;
  keyLight.intensity = 3.2 * Number(tuning.light) / 68;
  const roughness = 0.035 + Number(tuning.roughness) / 180;
  const metalness = Number(tuning.metalness) / 100;
  for (const group of rings) {
    for (const material of group.userData.metalMaterials) {
      material.roughness = roughness;
      material.metalness = metalness;
      material.envMapIntensity = 1.1 + Number(tuning.reflection) / 100 * 0.65;
    }
    if (group.userData.productRing) {
      group.userData.metalMaterials[0].roughness += 0.025;
      if (group.userData.ceramic) {
        group.userData.metalMaterials[0].metalness = 0.08;
        group.userData.metalMaterials[0].roughness = Math.max(0.22, roughness + 0.08);
      }
      group.userData.metalMaterials[1].roughness += 0.055;
      group.userData.metalMaterials[1].metalness = Math.max(0.6, metalness - 0.08);
      group.userData.metalMaterials[2].roughness = Math.max(0.07, roughness - 0.055);
      group.userData.metalMaterials[2].metalness = 1;
      group.userData.metalMaterials[3].roughness += 0.035;
    } else {
      group.userData.metalMaterials[1].roughness += 0.05;
      group.userData.metalMaterials[1].metalness = Math.max(0.6, metalness - 0.08);
      group.userData.metalMaterials[2].roughness = Math.max(0.07, roughness - 0.05);
      group.userData.metalMaterials[2].metalness = 1;
      group.userData.metalMaterials[3].roughness += 0.05;
    }
    const finish = surfaceSettings[group.userData.selectIndex];
    if (finish.finish === 'brushed' && finish.strength > 0) {
      group.userData.metalMaterials[0].roughness += 0.08 + 0.08 * finish.strength / 100;
    } else if (finish.finish === 'satin' && finish.strength > 0) {
      group.userData.metalMaterials[0].roughness += 0.1 + 0.16 * finish.strength / 100;
    }
  }
}

for (const key of Object.keys(tuning)) {
  const input = $('#' + key);
  if (!input) continue;
  input.value = tuning[key];
  const label = input.nextElementSibling;
  label.value = key === 'speed' && !tuning[key] ? '关闭' : input.value + '%';
  input.addEventListener('input', () => {
    tuning[key] = Number(input.value);
    label.value = key === 'speed' && !tuning[key] ? '关闭' : input.value + '%';
    try { localStorage.setItem('ring-tuning-v2', JSON.stringify(tuning)); } catch {}
    if (key === 'spacing' && !poseAnimation) {
      poses = rings.map((_, index) => poseFor(index, selected));
    }
    applyLighting();
  });
}
applyLighting();
surfaceSettings.forEach((_, index) => applySurfaceTexture(index));
surfaceSettings.forEach((_, index) => applyInnerRotation(index));
updateSurfaceColor(displayedColor);
Promise.resolve().then(restoreTextures).then(loadBundledTexture)
  .then(() => Promise.all(ringVariants.map((_, index) => installProductRing(index)))).then(() => {
  productsReady = true;
  $('#stage').classList.remove('is-loading');
  if (!rings.some((ring) => ring.userData.productRing)) $('#stage').classList.add('is-error');
});

function renderFrame(now) {
  const instant = reducedMotion.matches;
  if (poseAnimation) {
    const progress = instant ? 1 : clamp01((now - poseAnimation.start) / poseAnimation.duration);
    const amount = carouselEase(progress, poseAnimation.phase);
    poses = poseAnimation.from.map((pose, index) => mixPose(pose, poseAnimation.to[index], amount));
    if (progress === 1) {
      const completedLeg = poseAnimation;
      poseAnimation = null;
      advanceCarousel(completedLeg);
    }
  }
  if (zoomAnimation) {
    const progress = instant ? 1 : clamp01((now - zoomAnimation.start) / zoomAnimation.duration);
    zoom = THREE.MathUtils.lerp(zoomAnimation.from, zoomAnimation.to, ease(progress));
    if (progress === 1) zoomAnimation = null;
  }
  if (colorAnimation) {
    const progress = instant ? 1 : clamp01((now - colorAnimation.start) / colorAnimation.duration);
    displayedColor.lerpColors(colorAnimation.from, colorAnimation.to, ease(progress));
    updateSurfaceColor(displayedColor);
    if (progress === 1) colorAnimation = null;
  }
  const seconds = instant ? 0 : (now - sceneStart) * 0.001;
  for (let i = 0; i < rings.length; i++) {
    const group = rings[i];
    const pose = poses[i];
    const isSelected = i === selected;
    const focus = isSelected ? zoom : 0;
    const focusRatio = Math.max(1, Number(tuning.focus) / 100);
    const focusedZ = camera.position.z - (camera.position.z - pose.z) / focusRatio;
    const opacity = pose.opacity * (isSelected ? 1 : 1 - zoom);
    group.userData.fade.value = clamp01(opacity);
    const exitDirection = Math.sign(pose.x) || (i < selected ? -1 : 1);
    group.position.set(
      pose.x + (isSelected ? 0 : exitDirection * zoom * 3),
      pose.y,
      THREE.MathUtils.lerp(pose.z, focusedZ, focus),
    );
    group.scale.setScalar(1);
    const relative = (i - selected + rings.length) % rings.length;
    const restingYaw = relative === rings.length - 1 ? -0.58 : 0;
    group.rotation.y = restingYaw + seconds * Number(tuning.speed) * 0.000002;
    group.rotation.z = 0;
    group.userData.product.rotation.set(pose.rx, pose.ry, pose.rz);
    const productVisible = productsReady && Boolean(group.userData.productRing) && opacity > 0.005;
    group.userData.product.visible = productVisible;
    groundRing(group);
  }
  camera.lookAt(0, 0.55 - zoom * 0.14, 0);
  modelShadow.render(renderer, Number(tuning.shadow) / 100);
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(renderFrame);

function refresh() {
  const choosingStyle = mode === 'style';
  $('#title').textContent = choosingStyle ? '选择你的戒指' : '选择你的材质';
  $('#title').dataset.mobileTitle = choosingStyle ? '选择你喜欢的款式' : '选择你的材质';
  $('#selection').textContent = '当前选择：' + styleNames[selected] + ' · ' +
    (surfaceSettings[selected].outerColor ? '自定义色' : metalNames[materialIndex]);
  $('#back').hidden = choosingStyle;
  $('#style-step').setAttribute('aria-current', choosingStyle ? 'step' : 'false');
  $('#material-step').setAttribute('aria-current', choosingStyle ? 'false' : 'step');
  $('#hint').hidden = !choosingStyle || $('.tuning').open;
  $('#options').setAttribute('aria-label', choosingStyle ? '戒指款式' : '金属材质');
  $('#options').replaceChildren(...(choosingStyle ? styleNames : metalNames).map((name, index) => {
    const button = document.createElement('button');
    button.textContent = choosingStyle
      ? mobileStyleLabels[index] : name;
    button.setAttribute('aria-pressed', index === (choosingStyle ? selected : materialIndex));
    button.onclick = () => choosingStyle ? selectRing(index) : selectMaterial(index);
    return button;
  }));
  $('#next').textContent = choosingStyle ? '下一步' : '确认选择';
  refreshSurfaceControls();
}

function selectRing(index) {
  if (mode !== 'style') setMode('style');
  carouselTarget = index;
  if (!poseAnimation) advanceCarousel();
}

function advanceCarousel(previousLeg = null) {
  if (carouselTarget === null) return;
  if (selected === carouselTarget) {
    carouselTarget = null;
    if (pendingMode) {
      const next = pendingMode;
      pendingMode = null;
      setMode(next);
    }
    return;
  }
  const forward = (carouselTarget - selected + rings.length) % rings.length;
  const backward = (selected - carouselTarget + rings.length) % rings.length;
  const direction = forward <= backward ? 1 : -1;
  const nextIndex = (selected + direction + rings.length) % rings.length;
  const remainingSteps = Math.min(forward, backward);
  const continuing = previousLeg && previousLeg.direction === direction &&
    ['start', 'cruise'].includes(previousLeg.phase);
  const phase = remainingSteps > 1
    ? (continuing ? 'cruise' : 'start')
    : (continuing ? 'end' : 'single');
  const variant = ringVariants[nextIndex];
  if (materialIndex !== variant.material || !displayedColor.equals(new THREE.Color(variant.color))) {
    colorAnimation = {
      from: displayedColor.clone(),
      to: new THREE.Color(variant.color),
      start: performance.now(),
      duration: 420,
    };
    materialIndex = variant.material;
  }
  const targets = rings.map((_, ringIndex) => poseFor(ringIndex, nextIndex));
  poseAnimation = {
    from: poses.map((pose) => ({ ...pose })),
    to: targets,
    start: performance.now(),
    duration: phase === 'single' ? 1250 : 420,
    direction,
    phase,
  };
  selected = nextIndex;
  updateSurfaceColor(displayedColor);
  refresh();
}

function selectMaterial(index) {
  if (index === materialIndex && !surfaceSettings[selected].outerColor) return;
  surfaceSettings[selected].outerColor = null;
  saveSurfaceSettings();
  colorAnimation = {
    from: displayedColor.clone(),
    to: new THREE.Color(metalColors[index]),
    start: performance.now(),
    duration: 650,
  };
  materialIndex = index;
  updateSurfaceColor(displayedColor);
  refresh();
}

function setMode(next) {
  if (next === 'material' && poseAnimation) {
    pendingMode = next;
    return;
  }
  if (next === 'style') pendingMode = null;
  if (next === mode) return;
  mode = next;
  zoomAnimation = {
    from: zoom,
    to: mode === 'material' ? 1 : 0,
    start: performance.now(),
    duration: 1250,
  };
  refresh();
}

$('#style-step').onclick = () => setMode('style');
$('#material-step').onclick = () => setMode('material');
$('#mobile-menu').onclick = () => {
  const header = document.querySelector('header');
  header.classList.toggle('mobile-nav-open');
  $('#mobile-menu').setAttribute('aria-expanded', String(header.classList.contains('mobile-nav-open')));
};
$('#mobile-next').onclick = () => $('#next').click();
$('#back').onclick = () => setMode('style');
$('#next').onclick = () => {
  if (mode === 'style') {
    setMode('material');
    return;
  }
  const selection = { ring: selected, material: materialIndex };
  try { localStorage.setItem('ring-selection', JSON.stringify(selection)); } catch {}
  $('#summary-text').textContent = styleNames[selected] + ' · ' +
    (surfaceSettings[selected].outerColor ? '自定义色' : metalNames[materialIndex]);
  $('#summary').showModal();
  window.dispatchEvent(new CustomEvent('product:confirm', { detail: selection }));
};
$('#close').onclick = $('#continue').onclick = () => $('#summary').close();
$('.tuning').addEventListener('toggle', () => {
  $('#hint').hidden = $('.tuning').open || mode !== 'style';
});

let down = null;
renderer.domElement.addEventListener('pointerdown', (event) => {
  down = { x: event.clientX, y: event.clientY };
});
renderer.domElement.addEventListener('pointerup', (event) => {
  if (!down || mode !== 'style') return;
  const dx = event.clientX - down.x;
  const dy = event.clientY - down.y;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
    const base = carouselTarget ?? selected;
    selectRing((base + (dx < 0 ? 1 : rings.length - 1)) % rings.length);
  } else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const meshes = rings.flatMap((ring) => {
      const result = [];
      ring.userData.product.traverse((object) => { if (object.isMesh) result.push(object); });
      return result;
    });
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (hit) selectRing(hit.object.userData.selectIndex);
  }
  down = null;
});
renderer.domElement.addEventListener('pointercancel', () => { down = null; });
renderer.domElement.tabIndex = 0;
renderer.domElement.addEventListener('keydown', (event) => {
  if (mode !== 'style' || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const base = carouselTarget ?? selected;
  selectRing((base + (event.key === 'ArrowRight' ? 1 : rings.length - 1)) % rings.length);
});

function resize() {
  const width = Math.max(1, host.clientWidth);
  const height = Math.max(1, host.clientHeight);
  renderer.setSize(width, height, false);
  modelShadow.resize(width);
  camera.aspect = width / height;
  const ratio = clamp01((width - 390) / (1280 - 390));
  const horizontalFov = THREE.MathUtils.lerp(34, 52, ratio) * Math.PI / 180;
  camera.fov = 2 * Math.atan(Math.tan(horizontalFov / 2) / camera.aspect) * 180 / Math.PI;
  camera.updateProjectionMatrix();
}
let resizeQueued = false;
new ResizeObserver(() => {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(() => {
    resizeQueued = false;
    resize();
  });
}).observe(host);
refresh();
resize();
