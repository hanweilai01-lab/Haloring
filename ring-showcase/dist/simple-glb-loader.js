import * as THREE from './assets/three.module.js';

// This product asset uses only triangle meshes with embedded geometry buffers.
export async function loadProductGLB(url, materialForPart) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`戒指模型加载失败：${response.status}`);
  const bytes = await response.arrayBuffer();
  const data = new DataView(bytes);
  if (data.getUint32(0, true) !== 0x46546c67 || data.getUint32(4, true) !== 2) {
    throw new Error('戒指模型不是 glTF 2.0 GLB');
  }
  const jsonLength = data.getUint32(12, true);
  if (data.getUint32(16, true) !== 0x4e4f534a) throw new Error('戒指模型缺少 JSON 数据');
  const document = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
  const binaryHeader = 20 + jsonLength;
  if (data.getUint32(binaryHeader + 4, true) !== 0x004e4942) {
    throw new Error('戒指模型缺少几何数据');
  }
  const binaryStart = binaryHeader + 8;

  function attribute(accessorIndex) {
    const accessor = document.accessors[accessorIndex];
    const view = document.bufferViews[accessor.bufferView];
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
    const componentBytes = accessor.componentType === 5126 || accessor.componentType === 5125 ? 4 : 2;
    const stride = view.byteStride || components * componentBytes;
    const start = binaryStart + (view.byteOffset || 0) + (accessor.byteOffset || 0);
    if (accessor.componentType === 5126) {
      const values = new Float32Array(accessor.count * components);
      for (let i = 0; i < accessor.count; i++) {
        for (let j = 0; j < components; j++) {
          values[i * components + j] = data.getFloat32(start + i * stride + j * 4, true);
        }
      }
      return new THREE.BufferAttribute(values, components);
    }
    if (components === 1 && [5123, 5125].includes(accessor.componentType)) {
      const values = accessor.componentType === 5123
        ? new Uint16Array(accessor.count) : new Uint32Array(accessor.count);
      for (let i = 0; i < accessor.count; i++) {
        values[i] = accessor.componentType === 5123
          ? data.getUint16(start + i * stride, true)
          : data.getUint32(start + i * stride, true);
      }
      return new THREE.BufferAttribute(values, 1);
    }
    throw new Error(`戒指模型使用了不支持的属性格式：${accessor.componentType}`);
  }

  const nodes = document.nodes.map((node) => {
    const object = new THREE.Group();
    object.name = node.name || '';
    if (node.translation) object.position.fromArray(node.translation);
    if (node.rotation) object.quaternion.fromArray(node.rotation);
    if (node.scale) object.scale.fromArray(node.scale);
    if (node.mesh !== undefined) {
      const mesh = document.meshes[node.mesh];
      for (const primitive of mesh.primitives) {
        if (primitive.mode !== undefined && primitive.mode !== 4) {
          throw new Error('戒指模型包含不支持的图元');
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', attribute(primitive.attributes.POSITION));
        if (primitive.attributes.NORMAL !== undefined) {
          geometry.setAttribute('normal', attribute(primitive.attributes.NORMAL));
        } else {
          geometry.computeVertexNormals();
        }
        if (primitive.attributes.TEXCOORD_0 !== undefined) {
          const uv = attribute(primitive.attributes.TEXCOORD_0);
          // Some outer shells export UVs in model units (one turn spans ~74).
          // Uploaded surface maps and the density control expect one unit per turn.
          if (object.name.includes('CeramicOuterShell')) {
            let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
            for (let i = 0; i < uv.count; i++) {
              minU = Math.min(minU, uv.getX(i));
              maxU = Math.max(maxU, uv.getX(i));
              minV = Math.min(minV, uv.getY(i));
              maxV = Math.max(maxV, uv.getY(i));
            }
            const spanU = maxU - minU;
            const spanV = maxV - minV;
            if (spanU > 1.01 || spanV > 1.01) {
              for (let i = 0; i < uv.count; i++) {
                uv.setXY(i, (uv.getX(i) - minU) / (spanU || 1),
                  (uv.getY(i) - minV) / (spanV || 1));
              }
            }
          }
          geometry.setAttribute('uv', uv);
        }
        if (primitive.indices !== undefined) geometry.setIndex(attribute(primitive.indices));
        const part = new THREE.Mesh(geometry, materialForPart(object.name));
        part.name = object.name;
        part.castShadow = true;
        part.receiveShadow = true;
        object.add(part);
      }
    }
    return object;
  });
  document.nodes.forEach((node, index) => {
    for (const child of node.children || []) nodes[index].add(nodes[child]);
  });
  const root = new THREE.Group();
  for (const node of document.scenes[document.scene || 0].nodes) root.add(nodes[node]);
  return root;
}
