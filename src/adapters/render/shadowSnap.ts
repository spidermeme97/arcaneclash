// Aggancio del centro delle ombre alla griglia dei texel nello spazio della luce: quando il giocatore
// si muove la shadow map scorre di texel interi e i bordi delle ombre non tremolano.
import * as THREE from 'three';

const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ALT_UP = new THREE.Vector3(0, 0, 1);

/**
 * `toLight`: direzione verso la luce (normalizzata). Gli assi coincidono con quelli della camera
 * ortografica della DirectionalLight (lookAt con up = +Y).
 */
export function snapShadowCenter(center: THREE.Vector3, toLight: THREE.Vector3, texel: number, out: THREE.Vector3): THREE.Vector3 {
  az.copy(toLight).normalize();
  ax.crossVectors(Math.abs(az.y) > 0.999 ? ALT_UP : UP, az);
  if (ax.lengthSq() < 1e-8) return out.copy(center);
  ax.normalize();
  ay.crossVectors(az, ax);
  const cx = center.dot(ax);
  const cy = center.dot(ay);
  const dx = Math.round(cx / texel) * texel - cx;
  const dy = Math.round(cy / texel) * texel - cy;
  return out.copy(center).addScaledVector(ax, dx).addScaledVector(ay, dy);
}
