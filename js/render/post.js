// 화면 필터(3-F, 두 맵 모두): 미니어처 흐림(화면 위·아래가 흐리고 가운데는 또렷), 바랜 색감, 귀퉁이 어둡게.
// 장면을 한 번 그림판에 그린 뒤 → 반 크기로 가로·세로 번지게 두 번 → 또렷한 그림과 섞어 화면에 그린다(그리기 호출 3번 추가).
// 설정 줄의 "필터" 단추로 끄면 이 과정을 건너뛰고 장면을 바로 화면에 그린다.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// 9칸 가우스 번짐(한 방향)
const BLUR = /* glsl */`
uniform sampler2D tMap;
uniform vec2 dir; // 한 칸 간격(uv)
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tMap, vUv) * 0.2270270;
  c += texture2D(tMap, vUv + dir * 1.3846154) * 0.3162162;
  c += texture2D(tMap, vUv - dir * 1.3846154) * 0.3162162;
  c += texture2D(tMap, vUv + dir * 3.2307692) * 0.0702703;
  c += texture2D(tMap, vUv - dir * 3.2307692) * 0.0702703;
  gl_FragColor = c;
}
`;

const MIX = /* glsl */`
uniform sampler2D tSharp;
uniform sampler2D tBlur;
uniform float focus, sharp, fade, saturation, contrast, vignette;
uniform vec3 tint;
varying vec2 vUv;
void main() {
  float d = abs((1.0 - vUv.y) - focus); // 화면 위 0 ~ 아래 1 기준으로 또렷한 띠에서 떨어진 정도
  float w = smoothstep(sharp, sharp + fade, d);
  vec3 c = mix(texture2D(tSharp, vUv).rgb, texture2D(tBlur, vUv).rgb, w);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  vec3 g = gl_FragColor.rgb;
  float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, saturation);
  g = (g - 0.5) * contrast + 0.5;
  g *= tint;
  vec2 q = vUv - 0.5;
  g *= 1.0 - vignette * pow(clamp(length(q) * 1.41421, 0.0, 1.0), 2.4);
  gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
}
`;

export function createPost(renderer, config) {
  const P = { ...config.post };
  const gl = renderer.extensions;
  // 밝기 단계가 뭉개지지 않게 가능하면 16비트 그림판을 쓴다(못 쓰는 폰은 8비트).
  const type = gl.has('EXT_color_buffer_half_float') || gl.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const sceneRT = new THREE.WebGLRenderTarget(1, 1, { type, samples: 4 });
  const blurA = new THREE.WebGLRenderTarget(1, 1, { type });
  const blurB = new THREE.WebGLRenderTarget(1, 1, { type });

  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);

  const blurMat = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: null }, dir: { value: new THREE.Vector2() } },
    vertexShader: VERT, fragmentShader: BLUR, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const mixMat = new THREE.ShaderMaterial({
    uniforms: {
      tSharp: { value: sceneRT.texture }, tBlur: { value: blurB.texture },
      focus: { value: P.focus }, sharp: { value: P.sharp }, fade: { value: P.fade },
      saturation: { value: P.saturation }, contrast: { value: P.contrast }, vignette: { value: P.vignette },
      tint: { value: new THREE.Vector3(...P.tint) },
    },
    vertexShader: VERT, fragmentShader: MIX, depthTest: false, depthWrite: false, toneMapped: false,
  });

  let stepX = 0, stepY = 0; // 번짐 한 칸(uv)
  const size = new THREE.Vector2();
  function resize() {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(1, size.x), h = Math.max(1, size.y);
    // 고해상도 폰(그림판 220만 점 넘게)에서는 가장자리 매끄럽게 하기를 4배 → 2배로 줄여 메모리·속도 부담을 낮춘다.
    const samples = w * h > 2.2e6 ? 2 : 4;
    if (sceneRT.samples !== samples) { sceneRT.samples = samples; sceneRT.dispose(); }
    sceneRT.setSize(w, h);
    const hw = Math.max(1, Math.round(w / 2)), hh = Math.max(1, Math.round(h / 2));
    blurA.setSize(hw, hh);
    blurB.setSize(hw, hh);
    // 가장 흐릴 때 번지는 정도(CSS 픽셀 → 반 크기 그림판의 칸). 9칸 커널의 바깥 칸이 약 3.2칸이라 그만큼 나눈다.
    const dpr = renderer.getPixelRatio();
    const reach = (P.blur * dpr) / 2 / 3.23;
    stepX = reach / hw;
    stepY = reach / hh;
  }

  return {
    resize,
    sceneRT,
    // 맵마다 다른 흐림 범위(config.post 위에 maps.<맵>.post를 덮어쓴 값)
    setLook(look) {
      const u = mixMat.uniforms;
      for (const k of ['focus', 'sharp', 'fade', 'saturation', 'contrast', 'vignette']) u[k].value = look[k];
      u.tint.value.set(...look.tint);
      P.blur = look.blur;
      resize();
    },
    // 장면을 필터를 거쳐 화면에 그린다.
    render(scene, camera) {
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);
      quad.material = blurMat;
      blurMat.uniforms.tMap.value = sceneRT.texture;
      blurMat.uniforms.dir.value.set(stepX, 0);
      renderer.setRenderTarget(blurA);
      renderer.render(quadScene, quadCam);
      blurMat.uniforms.tMap.value = blurA.texture;
      blurMat.uniforms.dir.value.set(0, stepY);
      renderer.setRenderTarget(blurB);
      renderer.render(quadScene, quadCam);
      quad.material = mixMat;
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCam);
    },
  };
}
