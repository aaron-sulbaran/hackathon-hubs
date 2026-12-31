// The small switch in "Needs you", drawn in this casing's colors: six frames, from asking (orange) through off to lit.
import * as THREE from './vendor/three.module.js';
import { Studio, rocker, canvasTexture } from './strip.js';
import { Solid, roundRect, flip } from './solid.js';
export async function switchArt({ colors }, { w = 80, h = 64, dpr = 2, samples = 40 } = {}) {
  const c = document.createElement('canvas'); c.style.cssText = `position:fixed;left:-999px;width:${w}px;height:${h}px`; document.body.append(c);
  const st = new Studio(c, { dark: true, maxDpr: dpr }), D = 2400, e = 56 * Math.PI / 180, S = (o) => new THREE.MeshStandardMaterial(o), P = (o) => new THREE.MeshPhysicalMaterial(o); st.stand(colors.hubGround);
  st.cam.fov = 2 * Math.atan(6.4 / 2 / D) * 180 / Math.PI; st.cam.near = D - 60; st.cam.far = D + 60; st.cam.position.set(0, 0.8 + Math.sin(e) * D, Math.cos(e) * D); st.cam.lookAt(0, 0.8, 0); st.cam.updateMatrixWorld(true);
  const add = (g, m, to = st.scene) => { const x = new THREE.Mesh(g, m); x.castShadow = x.receiveShadow = true; to.add(x); return x; };
  add(new Solid().block(roundRect(6.4, 4.7, 0.55, 8), 0, 1.5, 0.28, { holes: [{ c: flip(roundRect(4.5, 2.86, 0.3, 6)), r: 0.18, y: 0.1 }], bottom: 0.05 }).geometry(), P({ color: colors.body, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.3 })); add(new Solid().cap(roundRect(4.6, 3, 0.3, 4), 0.15).geometry(), S({ color: '#070706', roughness: 0.95 }));
  const g = new THREE.Group(); st.scene.add(g); g.position.y = 1.4; g.scale.setScalar(1.76); add(rocker(), P({ color: '#161513', roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.3, envMapIntensity: 0.7 }), g);
  const glow = S({ color: '#2B2A26', emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.4 }); add(new Solid().block(roundRect(1.34, 0.24, 0.115, 6), 0, 0.03, 0.01).geometry(), glow, g).position.y = 0.112;
  const map = canvasTexture(256, 128, (x) => { const q = x.createRadialGradient(0, 0, 0, 0, 0, 1); [[0, 1], [0.35, 0.42], [0.7, 0.1], [1, 0]].forEach(([a, b]) => q.addColorStop(a, `rgba(255,255,255,${b})`)); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 128); x.translate(128, 64); x.scale(128, 64); x.fillStyle = q; x.fillRect(-1, -1, 2, 2); });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.26, 1.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); halo.position.y = 0.21; g.add(halo);
  const live = new THREE.Color(colors.live).lerp(new THREE.Color('#ffffff'), 0.45), out = document.createElement('canvas'), W = Math.round(w * dpr), H = Math.round(h * dpr); out.width = W * 6; out.height = H; const x = out.getContext('2d');
  [[0, 1, true], [0, 0], [0.25, 0], [0.5, 0.1], [0.75, 0.5], [1, 1]].forEach(([on, k, ask], i) => { g.rotation.x = -0.15 + 0.3 * on; glow.emissive.set(ask ? '#FF6A00' : live); glow.emissiveIntensity = (ask ? 1.5 : 3.4) * k; halo.material.color.set(ask ? '#FF6A00' : colors.live); halo.material.opacity = 0.6 * k; Object.defineProperty(st, 'maxDpr', { value: dpr, writable: true }); st.size(); st.start(st.full); for (let n = 0; n < samples; n++) st.sample(); st.present(); x.drawImage(c, 0, 0, c.width, c.height, i * W, 0, W, H); });
  st.r.dispose(); st.r.forceContextLoss(); c.remove(); return out.toDataURL('image/png');
}
