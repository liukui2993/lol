import * as THREE from 'three';
import { MAP_SIZE } from '../core/mapData';
import { clamp } from '../core/math';
import { Vec2 } from '../core/types';

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  target: Vec2;
  locked = true;
  spaceHeld = false;
  height = 26;
  private mouseNormX = 0.5;
  private mouseNormY = 0.5;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(aspect: number, startPos: Vec2) {
    this.camera = new THREE.PerspectiveCamera(46, aspect, 0.5, 280);
    this.target = { ...startPos };
    this.applyCameraTransform();
  }

  onResize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  onMouseMove(clientX: number, clientY: number, width: number, height: number): void {
    this.mouseNormX = clientX / Math.max(1, width);
    this.mouseNormY = clientY / Math.max(1, height);
  }

  onWheel(deltaY: number): void {
    this.height = clamp(this.height + Math.sign(deltaY) * 2.0, 17, 38);
  }

  jumpTo(pos: Vec2): void {
    this.target.x = clamp(pos.x, 4, MAP_SIZE - 4);
    this.target.z = clamp(pos.z, 4, MAP_SIZE - 4);
  }

  update(playerPos: Vec2, dt: number): void {
    if (this.locked || this.spaceHeld) {
      const followSpeed = Math.min(1, dt * 11);
      this.target.x += (playerPos.x - this.target.x) * followSpeed;
      this.target.z += (playerPos.z - this.target.z) * followSpeed;
    } else {
      // Classic LOL edge-panning when free camera is active
      const panSpeed = 42 * dt;
      const edge = 0.03;
      if (this.mouseNormX < edge) this.target.x -= panSpeed;
      if (this.mouseNormX > 1 - edge) this.target.x += panSpeed;
      if (this.mouseNormY < edge) this.target.z -= panSpeed;
      if (this.mouseNormY > 1 - edge) this.target.z += panSpeed;
    }

    this.target.x = clamp(this.target.x, 4, MAP_SIZE - 4);
    this.target.z = clamp(this.target.z, 4, MAP_SIZE - 4);
    this.applyCameraTransform();
  }

  private applyCameraTransform(): void {
    // Classic LOL ~56 deg elevation looking north (-Z)
    const zOffset = this.height * 0.72;
    this.camera.position.set(this.target.x, this.height, this.target.z + zOffset);
    this.camera.lookAt(this.target.x, 0, this.target.z);
  }

  screenToWorld(clientX: number, clientY: number, rect: DOMRect): Vec2 {
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.groundPlane, hit);
    return { x: clamp(hit.x, 1, MAP_SIZE - 1), z: clamp(hit.z, 1, MAP_SIZE - 1) };
  }
}
