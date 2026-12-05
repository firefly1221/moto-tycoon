import * as THREE from './three/three.module.js';

export function createPostEffects(renderer) {
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    colorSpace: THREE.LinearSRGBColorSpace,
  });
  const bufferSize = new THREE.Vector2();
  const texel = new THREE.Vector2(1, 1);
  const uniforms = {
    source: { value: target.texture },
    texel: { value: texel },
    tilt: { value: 0 },
    focusBounds: { value: new THREE.Vector4() },
    vignette: { value: 0 },
    bloom: { value: hdr ? 0.11 : 0 },
    wideEffects: { value: 1 },
    grade: { value: new THREE.Vector3() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 vPostUv;
      void main() {
        vPostUv = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vPostUv;
      uniform sampler2D source;
      uniform vec2 texel;
      uniform float tilt;
      uniform vec4 focusBounds;
      uniform float vignette;
      uniform float bloom;
      uniform float wideEffects;
      uniform vec3 grade;

      float luma(vec3 color) {
        return dot(color, vec3(0.2126, 0.7152, 0.0722));
      }
      vec3 bloomTap(vec3 color) {
        float peak = max(color.r, max(color.g, color.b));
        return min(color, vec3(4.0)) * smoothstep(1.05, 2.65, peak);
      }
      void main() {
        vec2 uv = vPostUv;
        vec3 center = texture2D(source, uv).rgb;
        vec3 left   = texture2D(source, uv - vec2(texel.x, 0.0)).rgb;
        vec3 right  = texture2D(source, uv + vec2(texel.x, 0.0)).rgb;
        vec3 down   = texture2D(source, uv - vec2(0.0, texel.y)).rgb;
        vec3 up     = texture2D(source, uv + vec2(0.0, texel.y)).rgb;

        // Only smooth pixels with a strong directional luminance edge.
        float xEdge = abs(luma(left) - luma(right));
        float yEdge = abs(luma(down) - luma(up));
        float edge = smoothstep(0.035, 0.22, max(xEdge, yEdge));
        vec3 neighbors = xEdge > yEdge ? (left + right) * 0.5 : (down + up) * 0.5;
        vec3 color = mix(center, neighbors, edge * 0.28);

        if (wideEffects > 0.5) {
          vec2 outside = max(focusBounds.xy - uv, uv - focusBounds.zw);
          float blur = smoothstep(0.0, 0.15, max(outside.x, outside.y)) * tilt;
          vec2 tap = texel * mix(2.8, 11.0, blur);
          vec3 a = texture2D(source, uv + tap * vec2(-0.87, -0.58)).rgb;
          vec3 b = texture2D(source, uv + tap * vec2(0.56, -0.91)).rgb;
          vec3 c = texture2D(source, uv + tap * vec2(0.91, 0.53)).rgb;
          vec3 d = texture2D(source, uv + tap * vec2(-0.51, 0.92)).rgb;
          color = mix(color, (a + b + c + d) * 0.25, blur * 0.82);
          color += (bloomTap(a) + bloomTap(b) + bloomTap(c) + bloomTap(d)) * (bloom * 0.25);
        }

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        // Grade luminance rather than independently posterizing R, G and B.
        float value = luma(gl_FragColor.rgb);
        float bands = value * 10.0;
        float stepped = (floor(bands) + smoothstep(0.23, 0.77, fract(bands))) / 10.0;
        gl_FragColor.rgb *= 1.0 + (stepped - value) * (0.40 * smoothstep(0.035, 0.16, value)) /
          max(value, 0.04);
        // Grade lightness separately from chroma to keep player colors readable in rain.
        vec3 graded = gl_FragColor.rgb;
        float lightness = luma(graded);
        float shadow = 1.0 - smoothstep(0.07, 0.44, lightness);
        float highlight = smoothstep(0.38, 0.86, lightness);
        float midtone = 1.0 - max(shadow, highlight);
        vec3 chroma = graded - lightness;
        float warmHue = smoothstep(0.012, 0.19, max(chroma.r, chroma.g) - chroma.b);
        float rain = grade.y;
        float contrast = grade.z * mix(1.0, 0.32, rain);
        float gradedLightness = lightness + contrast * (lightness - 0.38);
        gradedLightness += rain * (0.023 * shadow - 0.048 * highlight);
        float colorGain = (0.13 * midtone + 0.09 * shadow) * (1.0 - 0.43 * rain);
        chroma *= 1.0 + colorGain - rain * (0.025 + 0.08 * warmHue + 0.065 * highlight);
        vec3 daylightTint = grade.x * (1.0 - rain) * (0.036 * midtone + 0.052 * highlight)
          * vec3(1.0, 0.22, -1.0);
        vec3 rainyTint = rain * (
          shadow * vec3(-0.013, 0.015, 0.026) +
          midtone * vec3(-0.026, 0.012, 0.033) +
          highlight * vec3(-0.037, 0.004, 0.025)
        );
        gl_FragColor.rgb = max(vec3(0.0), gradedLightness + chroma + daylightTint + rainyTint);
        vec2 lens = uv * 2.0 - 1.0;
        gl_FragColor.rgb *= 1.0 - vignette * smoothstep(0.40, 1.90, dot(lens, lens));
        #include <colorspace_fragment>
      }
    `,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const screen = new THREE.Mesh(geometry, material);
  screen.frustumCulled = false;
  const screenScene = new THREE.Scene();
  const screenCamera = new THREE.Camera();
  screenScene.add(screen);
  const projectPoint = new THREE.Vector3();
  let tiltStrength = 0;
  let vignetteStrength = 0;

  return {
    resize() {
      renderer.getDrawingBufferSize(bufferSize);
      const width = Math.max(1, bufferSize.x);
      const height = Math.max(1, bufferSize.y);
      target.setSize(width, height);
      texel.set(1 / width, 1 / height);
    },
    render(scene, camera, overview, renderScale, temperature, overcast, contrast, lens) {
      const { boardEdge, daylight, dt, immediate } = lens;
      const blend = immediate ? 1 : 1 - Math.exp(-dt * 7);
      tiltStrength = THREE.MathUtils.lerp(tiltStrength, overview ? 1 : 0, blend);
      const bright = daylight * (1 - overcast * .72);
      const vignetteTarget = (overview ? .20 : .065) * (.40 + .60 * bright);
      vignetteStrength = THREE.MathUtils.lerp(vignetteStrength, vignetteTarget, blend);
      uniforms.tilt.value = tiltStrength;
      uniforms.vignette.value = vignetteStrength;
      uniforms.wideEffects.value = renderScale >= 0.72 ? 1 : 0;
      if (uniforms.wideEffects.value && tiltStrength > .001) {
        let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
        for (let corner = 0; corner < 4; corner++) {
          projectPoint.set(corner & 1 ? boardEdge : -boardEdge, .52,
            corner & 2 ? boardEdge : -boardEdge).project(camera);
          const { x, y } = projectPoint;
          left = Math.min(left, x);
          bottom = Math.min(bottom, y);
          right = Math.max(right, x);
          top = Math.max(top, y);
        }
        uniforms.focusBounds.value.set(left * .5 + .49, bottom * .5 + .49, right * .5 + .51, top * .5 + .51);
      }
      uniforms.grade.value.set(temperature, overcast, contrast);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(screenScene, screenCamera);
    },
  };
}
