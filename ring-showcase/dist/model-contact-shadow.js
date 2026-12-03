import * as THREE from './assets/three.module.js';

// Render the underside of the actual shells into a ground-space height mask.
// The nearest surface wins in depth, so inner/back surfaces cannot double-darken it.
export class ModelContactShadow {
  constructor(scene, groundY) {
    this.groundY = groundY;
    this.sources = new Map();
    this.scene = new THREE.Scene();
    this.extent = 4.5;
    this.resolution = 1024;
    this.camera = new THREE.OrthographicCamera(-this.extent, this.extent, this.extent, -this.extent, 0.01, 4);
    this.camera.position.set(0, groundY - 0.1, 0);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(0, 1, 0);
    const target = (depthBuffer = false) => new THREE.WebGLRenderTarget(this.resolution, this.resolution, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer,
    });
    this.raw = target(true);
    this.scratch = target();
    this.soft = target();
    this.wide = target();
    this.blurScene = new THREE.Scene();
    this.blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.blurCamera.position.z = 1;
    this.blurMaterial = new THREE.ShaderMaterial({
      uniforms: { image: { value: null }, step: { value: new THREE.Vector2() } },
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
      fragmentShader: `
        uniform sampler2D image;
        uniform vec2 step;
        varying vec2 vUv;
        void main(){
          float a = texture2D(image,vUv).a * 0.227027;
          a += texture2D(image,vUv+step*1.384615).a * 0.316216;
          a += texture2D(image,vUv-step*1.384615).a * 0.316216;
          a += texture2D(image,vUv+step*3.230769).a * 0.070270;
          a += texture2D(image,vUv-step*3.230769).a * 0.070270;
          gl_FragColor=vec4(1.0,1.0,1.0,a);
        }`,
    });
    this.blurScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMaterial));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        softMap: { value: this.soft.texture },
        wideMap: { value: this.wide.texture },
        strength: { value: 0.65 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `
        uniform sampler2D softMap;
        uniform sampler2D wideMap;
        uniform float strength;
        varying vec2 vUv;
        void main(){
          float a = texture2D(softMap,vUv).a*0.78 + texture2D(wideMap,vUv).a*0.22;
          gl_FragColor=vec4(vec3(0.032,0.028,0.025),a*strength);
          #include <colorspace_fragment>
        }`,
    });
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(this.extent*2, this.extent*2), this.material);
    this.plane.rotation.x = Math.PI / 2;
    this.plane.position.y = groundY + 0.002;
    this.plane.renderOrder = 1;
    scene.add(this.plane);
    this.savedColor = new THREE.Color();
  }

  setSource(group, mesh) {
    const old = this.sources.get(group);
    if (old) {
      this.scene.remove(old.proxy);
      old.proxy.material.dispose();
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { groundY: { value: this.groundY }, fade: { value: 1 } },
      side: THREE.DoubleSide,
      blending: THREE.NoBlending,
      vertexShader: `
        uniform float groundY;
        varying float heightAboveGround;
        void main(){
          vec4 world = modelMatrix*vec4(position,1.0);
          heightAboveGround = max(0.0,world.y-groundY);
          world.x += heightAboveGround*0.52;
          world.z -= heightAboveGround*0.22;
          gl_Position = projectionMatrix*viewMatrix*world;
        }`,
      fragmentShader: `
        uniform float fade;
        varying float heightAboveGround;
        void main(){
          float contact = 0.9*exp(-heightAboveGround*10.0);
          float directional = 0.20*exp(-heightAboveGround*3.5);
          gl_FragColor=vec4(1.0,1.0,1.0,min(1.0,contact+directional)*fade);
        }`,
    });
    const proxy = new THREE.Mesh(mesh.geometry, material);
    proxy.matrixAutoUpdate = false;
    proxy.frustumCulled = false;
    this.scene.add(proxy);
    this.sources.set(group, { mesh, proxy });
  }

  resize(viewportWidth) {
    const resolution = viewportWidth < 600 ? 512 : 1024;
    if (resolution === this.resolution) return;
    this.resolution = resolution;
    for (const target of [this.raw, this.scratch, this.soft, this.wide]) {
      target.setSize(resolution, resolution);
    }
  }

  blur(renderer, source, output, radius) {
    this.blurMaterial.uniforms.image.value = source.texture;
    this.blurMaterial.uniforms.step.value.set(radius / this.resolution, 0);
    renderer.setRenderTarget(this.scratch);
    renderer.render(this.blurScene, this.blurCamera);
    this.blurMaterial.uniforms.image.value = this.scratch.texture;
    this.blurMaterial.uniforms.step.value.set(0, radius / this.resolution);
    renderer.setRenderTarget(output);
    renderer.render(this.blurScene, this.blurCamera);
  }

  render(renderer, strength) {
    this.material.uniforms.strength.value = strength;
    for (const [group, { mesh, proxy }] of this.sources) {
      mesh.updateWorldMatrix(true, false);
      proxy.matrix.copy(mesh.matrixWorld);
      proxy.material.uniforms.fade.value = group.userData.fade.value;
      proxy.visible = group.userData.product.visible;
    }
    const previousTarget = renderer.getRenderTarget();
    renderer.getClearColor(this.savedColor);
    const previousAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0xffffff, 0);
    renderer.setRenderTarget(this.raw);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.blur(renderer, this.raw, this.soft, 1.0);
    this.blur(renderer, this.soft, this.wide, 4.0);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(this.savedColor, previousAlpha);
  }
}
