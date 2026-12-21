import * as THREE from 'three';

// Fires and lanterns are eight point lights that move to wherever they are
// needed. As it comes, three.js writes the full lighting sum into every shader
// eight times over, lit or not. This writes it once, in a loop that passes over
// lights that are out: quicker to run by day, and much less for the graphics
// driver to compile. (Lights that cast shadows, as indoors, keep the original.)

const HEAD = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';

const LOOP = /* glsl */ `
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct ) && NUM_POINT_LIGHT_SHADOWS == 0
  for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
    PointLight rwLight = pointLights[ i ];
    if ( rwLight.color != vec3( 0.0 ) ) {
      getPointLightInfo( rwLight, geometryPosition, directLight );
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
  }
#endif
`;

/** Swap the point light sum in a copy of three's lighting shader. Unchanged if three has moved on. */
export function skipUnlit(chunk) {
  if (!chunk.includes(HEAD)) { console.warn('point light shader not recognised; using the original'); return chunk; }
  return chunk.replace(HEAD, `${LOOP}\n${HEAD} && NUM_POINT_LIGHT_SHADOWS > 0`);
}

/** Call once, before any material is compiled. */
export function installLights() {
  THREE.ShaderChunk.lights_fragment_begin = skipUnlit(THREE.ShaderChunk.lights_fragment_begin);
}
