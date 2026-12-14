import { ShaderChunk } from 'three';
import { describe, expect, it } from 'vitest';
import { useRadialFog } from '../src/core/fog.js';

const CHUNKS = ['fog_vertex', 'fog_fragment', 'fog_pars_vertex', 'fog_pars_fragment'];

describe('radial fog patch', () => {
  it('replaces depth-based fog with distance-based fog in all four chunks', () => {
    useRadialFog();
    expect(ShaderChunk.fog_fragment).toContain('length( vFogPos )');
    expect(ShaderChunk.fog_fragment).not.toMatch(/smoothstep\( fogNear, fogFar, vFogDepth/);
    expect(ShaderChunk.fog_vertex).toContain('vFogPos = mvPosition.xyz;');
    expect(ShaderChunk.fog_pars_vertex).toContain('varying vec3 vFogPos;');
    expect(ShaderChunk.fog_pars_fragment).toContain('varying vec3 vFogPos;');
  });

  it('is idempotent (calling it again does not stack edits)', () => {
    useRadialFog();
    const before = CHUNKS.map((k) => ShaderChunk[k]);
    useRadialFog(); useRadialFog();
    expect(CHUNKS.map((k) => ShaderChunk[k])).toEqual(before);
    expect(ShaderChunk.fog_vertex.split('vFogPos = mvPosition.xyz;').length - 1).toBe(1);
  });
});
