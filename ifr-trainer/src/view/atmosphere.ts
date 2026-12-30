/** Haze and sky of a clear day. Clouds, visibility and night come with the weather (Milestone 7). */
import { BackSide, Color, FogExp2, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Material } from "three";

/** Distance at which a dark object fades into the haze. Koschmieder: 5% of its contrast is left there. */
export const VISIBILITY_M = 40_000;
/** Share of the light that is lost in each meter. */
export const EXTINCTION = Math.log(20) / VISIBILITY_M;

const HORIZON = new Color(0xc6d3dc), ZENITH = new Color(0x4a80c0);

export const haze = (): FogExp2 => new FogExp2(HORIZON, EXTINCTION);

/** The haze of three.js thins out with the square of the distance to the screen plane. This is the physical law, with the true distance. */
export function inHaze<M extends Material>(material: M): M {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <fog_vertex>", "vFogDepth = length(mvPosition.xyz);");
    shader.fragmentShader = shader.fragmentShader.replace("#include <fog_fragment>", "gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, exp(-fogDensity * vFogDepth));");
  };
  return material;
}

/** Sphere around the camera, drawn before the ground, which hides it although it is farther away. The cockpit is already there, and stays. */
export function sky(): { readonly mesh: Mesh; readonly up: Vector3 } {
  const up = new Vector3(0, 1, 0);
  const mesh = new Mesh(new SphereGeometry(100, 48, 32), new ShaderMaterial({
    side: BackSide, depthWrite: false,
    uniforms: { up: { value: up }, horizon: { value: HORIZON }, zenith: { value: ZENITH } },
    vertexShader: "varying vec3 vDirection; void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform vec3 up; uniform vec3 horizon; uniform vec3 zenith; varying vec3 vDirection;
      void main() {
        float high = max(0.0, dot(normalize(vDirection), up));
        gl_FragColor = vec4(mix(horizon, zenith, 1.0 - exp(-4.0 * high)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return { mesh, up };
}
