import * as THREE from './assets/three.module.js';

// Radiance RGBE reader for the small, preprocessed environment map.
export async function loadRadianceHDR(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HDR 加载失败：${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const header = new TextDecoder('ascii').decode(bytes.subarray(0, 256));
  const dimensions = /\n-Y (\d+) \+X (\d+)\n/.exec(header);
  if (!dimensions) throw new Error('HDR 尺寸格式不受支持');
  const height = Number(dimensions[1]);
  const width = Number(dimensions[2]);
  let offset = dimensions.index + dimensions[0].length;
  const pixels = new Float32Array(width * height * 4);
  const scanline = new Uint8Array(width * 4);

  for (let row = 0; row < height; row++) {
    if (bytes[offset++] !== 2 || bytes[offset++] !== 2 ||
        ((bytes[offset++] << 8) | bytes[offset++]) !== width) {
      throw new Error('HDR 扫描行格式不受支持');
    }
    for (let channel = 0; channel < 4; channel++) {
      let column = 0;
      while (column < width) {
        const packet = bytes[offset++];
        const count = packet > 128 ? packet - 128 : packet;
        if (!count || column + count > width) throw new Error('HDR RLE 数据损坏');
        if (packet > 128) {
          const value = bytes[offset++];
          for (let i = 0; i < count; i++) scanline[(column + i) * 4 + channel] = value;
        } else {
          for (let i = 0; i < count; i++) scanline[(column + i) * 4 + channel] = bytes[offset++];
        }
        column += count;
      }
    }
    for (let column = 0; column < width; column++) {
      const source = column * 4;
      const target = (row * width + column) * 4;
      const exponent = scanline[source + 3];
      const factor = exponent ? Math.pow(2, exponent - 136) : 0;
      pixels[target] = scanline[source] * factor;
      pixels[target + 1] = scanline[source + 1] * factor;
      pixels[target + 2] = scanline[source + 2] * factor;
      pixels[target + 3] = 1;
    }
  }

  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
