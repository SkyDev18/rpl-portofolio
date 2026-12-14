import { ShaderChunk } from 'three';

/*
 * Radial fog: fog density depends on the DISTANCE from the camera, not on view-space depth.
 *
 * three.js fog uses depth (-z in view space), so turning the camera changes how far you can see along
 * the corridor. The gallery now turns the camera up to 90 degrees to face a wall front-on; with depth fog
 * the corridor's far end would suddenly become visible (and recycling would pop). With radial fog the
 * visible range is the same in every direction, so the recycling window never depends on the yaw.
 *
 * Distance is computed per FRAGMENT from an interpolated view-space position (exact, because position
 * interpolates linearly across a triangle); interpolating a precomputed length per vertex would be wrong
 * on the large shell planes.
 *
 * Patches the shared shader chunks once, before any material is compiled. Throws if three.js changes the
 * chunks, so a library upgrade can never silently fall back to depth fog (which would break recycling).
 */
const MARK = '/* radial-fog */';

export function useRadialFog() {
  if (ShaderChunk.fog_fragment.includes(MARK)) return;
  const edit = (name, from, to) => {
    if (!ShaderChunk[name].includes(from)) throw new Error(`radial fog: three.js chunk "${name}" changed; update src/core/fog.js`);
    ShaderChunk[name] = ShaderChunk[name].replaceAll(from, to);
  };
  edit('fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogPos;');
  edit('fog_vertex', 'vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvFogPos = mvPosition.xyz;');
  edit('fog_pars_fragment', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogPos;');
  edit('fog_fragment', 'vFogDepth', 'length( vFogPos )');
  ShaderChunk.fog_fragment = `${MARK}${ShaderChunk.fog_fragment}`;
}
