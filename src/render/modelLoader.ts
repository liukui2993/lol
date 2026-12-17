import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface LoadedGlbAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

class ModelRegistry {
  private loader = new GLTFLoader();
  private cache = new Map<string, Promise<LoadedGlbAsset>>();

  load(relativePath: string): Promise<LoadedGlbAsset> {
    let cached = this.cache.get(relativePath);
    if (!cached) {
      // Works seamlessly on Vite dev, Vite production build (base: './'), and Electron file://
      const url = `./models/${relativePath}`;
      cached = new Promise<LoadedGlbAsset>((resolve, reject) => {
        this.loader.load(
          url,
          (gltf: GLTF) => {
            gltf.scene.traverse((obj) => {
              if (obj instanceof THREE.Mesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
              }
            });
            resolve({ scene: gltf.scene, animations: gltf.animations ?? [] });
          },
          undefined,
          (err) => reject(err),
        );
      });
      this.cache.set(relativePath, cached);
    }
    return cached;
  }

  async instantiate(relativePath: string): Promise<LoadedGlbAsset> {
    const asset = await this.load(relativePath);
    const cloned = asset.scene.clone(true);
    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => m.clone());
        } else if (obj.material) {
          obj.material = obj.material.clone();
        }
      }
    });
    return { scene: cloned, animations: asset.animations };
  }
}

export const modelRegistry = new ModelRegistry();
