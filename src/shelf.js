// A fixed, labelled slot always refills with the same model. Draw the resting
// pieces together by material and keep the actual objects for picking. A grab
// changes a few index ranges, never rebuilds a mesh or changes a shader.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';

export function batchShelf(scene, slots) {
  const groups = new Map();
  const tip = new THREE.MeshBasicMaterial({ color: 0xd8d2b8 });
  function add(slot, material, geometry) {
    let parts = groups.get(material);
    if (!parts) {
      parts = [];
      groups.set(material, parts);
    }
    parts.push({ slot, geometry });
  }
  for (const slot of slots) {
    const item = slot.item;
    // The strand of crackers is a world-space rope with its own instances.
    if (!item || item.beltPts) continue;
    slot.batches = new Set();
    item.root.updateWorldMatrix(true, true);
    item.root.traverseVisible((part) => {
      if (!part.isMesh) return;
      add(slot, part.material, part.geometry.clone().applyMatrix4(part.matrixWorld));
    });
    add(slot, tip, new THREE.SphereGeometry(0.006, 6, 4).applyMatrix4(item.fuseAnchor.matrixWorld));
    slot.displayed = true;
    item.root.visible = false;
  }
  const rack = new THREE.Group();
  rack.name = 'Shelf inventory';
  scene.add(rack);
  for (const [material, parts] of groups) {
    const geometry = mergeGeometries(parts.map((p) => p.geometry));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = material !== tip;
    rack.add(mesh);
    const index = geometry.index;
    index.setUsage(THREE.DynamicDrawUsage);
    let offset = 0;
    const sections = parts.map(({ slot, geometry: g }) => {
      const indices = index.array.slice(offset, offset + g.index.count);
      offset += indices.length;
      g.dispose();
      return { slot, indices };
    });
    const refresh = () => {
      let count = 0;
      for (const section of sections) {
        if (!section.slot.displayed) continue;
        index.array.set(section.indices, count);
        count += section.indices.length;
      }
      geometry.setDrawRange(0, count);
      mesh.visible = count > 0;
      index.needsUpdate = true;
    };
    for (const section of sections) section.slot.batches.add(refresh);
  }
}

export function setOnShelf(slot, displayed) {
  if (!slot.batches || slot.displayed === displayed) return;
  slot.displayed = displayed;
  slot.item.root.visible = !displayed;
  for (const refresh of slot.batches) refresh();
}
