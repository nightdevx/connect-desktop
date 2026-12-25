// The sea around the country and the clouds that pass over both.
import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  type Material,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RedFormat,
  Vector3,
} from "three";
import { INNER_D, INNER_W } from "./layout";
import { COLUMNS, REACH, ROWS, type Terrain } from "./terrain";

export const CLOUDS = 4;

/** Clouds darken what lies under them inside the materials themselves: that costs
 *  a few additions instead of a new shadow map in every frame. */
export class Weather {
  /** Middle of each shadow on the board, and its radius. */
  public readonly shadows = Array.from({ length: CLOUDS }, () => new Vector3(0, 0, 0.1));
  public readonly time = { value: 0 };

  public shade(material: Material, colour = "", normal = ""): void {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uShadows: { value: this.shadows }, uTime: this.time });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vec4 ground = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            ground = instanceMatrix * ground;
          #endif
          vGround = (modelMatrix * ground).xz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec2 vGround;
          uniform vec3 uShadows[${CLOUDS}];
          uniform float uTime;`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          ${colour}
          float shade = 0.0;
          for (int i = 0; i < ${CLOUDS}; i++) {
            vec2 off = vGround - uShadows[i].xy;
            float wobble = 1.0 + 0.16 * sin(atan(off.y, off.x) * 5.0 + float(i));
            shade = max(shade, smoothstep(1.0, 0.55, length(off * vec2(0.72, 1.15)) / (uShadows[i].z * wobble)));
          }
          diffuseColor.rgb *= 1.0 - 0.34 * shade;`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${normal}`);
    };
    material.customProgramCacheKey = () => `turkiye${colour.length}`;
  }
}

const COLOUR = `
  float coast = texture2D(map, vMapUv).r * ${REACH.toFixed(2)};
  float swell = sin(vGround.x * 4.1 + uTime * 0.5) * sin(vGround.y * 5.3 - uTime * 0.4 + vGround.x * 1.7);
  float far = coast + swell * 0.018;
  vec3 water = mix(vec3(0.24, 0.80, 0.74), vec3(0.03, 0.47, 0.56), smoothstep(0.0, 0.26, far));
  water = mix(water, vec3(0.006, 0.15, 0.31), smoothstep(0.16, 1.05, far));
  // Soft lines of foam run in, never all along the coast at once, and fade on the beach.
  float patches = 0.5 + 0.5 * sin(vGround.x * 9.0 + vGround.y * 5.0 + uTime * 0.25) * sin(vGround.y * 8.0 - vGround.x * 4.0 - uTime * 0.2);
  float foam = smoothstep(0.7, 1.0, sin(coast * 78.0 + uTime * 0.6 + swell * 0.9)) * smoothstep(0.17, 0.05, coast) * 0.6 * patches;
  foam = max(foam, smoothstep(0.026, 0.004, coast) * (0.35 + 0.4 * patches));
  diffuseColor.rgb = mix(water, vec3(1.0), foam);`;

const NORMAL = `
  vec2 wave = vec2(
    sin(vGround.x * 11.0 + uTime * 1.1) + sin(vGround.x * 7.0 - vGround.y * 9.0 + uTime * 0.8),
    sin(vGround.y * 12.0 - uTime * 0.9) + sin(vGround.x * 8.0 + vGround.y * 6.0 - uTime * 0.7));
  normal = normalize(normal + vec3(wave * 0.02, 0.0));`;

export function sea(terrain: Terrain, weather: Weather, level: number): Mesh {
  const wide = COLUMNS + 1;
  const data = new Uint16Array(terrain.shore.length);
  for (let row = 0; row <= ROWS; row += 1) {
    for (let column = 0; column < wide; column += 1) {
      data[(ROWS - row) * wide + column] = DataUtils.toHalfFloat(-terrain.shore[row * wide + column] / REACH);
    }
  }
  const coast = new DataTexture(data, wide, ROWS + 1, RedFormat, HalfFloatType);
  coast.magFilter = LinearFilter;
  coast.minFilter = LinearFilter;
  coast.needsUpdate = true;
  // As the material's map it is freed with it, and gives the shader its uv.
  const material = new MeshStandardMaterial({ map: coast, roughness: 0.45 });
  weather.shade(material, COLOUR, NORMAL);
  const mesh = new Mesh(new PlaneGeometry(INNER_W, INNER_D).rotateX(-Math.PI / 2), material);
  mesh.position.y = level;
  mesh.receiveShadow = true;
  return mesh;
}
