import {
  MathUtils,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from "three";
import type { OfficeLayout } from "../layout";

/**
 * A "game" top-down camera (CA5): a fixed downward tilt, no rotation, so the
 * view never leaves the top view. Wheel/pinch zoom, drag/two-finger pan, keyboard
 * and an eased focus on a robot. Motion eases towards a goal each frame.
 */

const FOV = 32;
const ELEVATION = MathUtils.degToRad(58);
const MIN_DISTANCE = 6;
const FOCUS_DISTANCE = 11;
const DRAG_THRESHOLD_PX = 5;
/** The height of the walls, for keeping the back wall in view (see `WALL_HEIGHT`). */
const WALL_TOP = 4;
/** How much of the screen the floor may take when the whole office is in view. */
const FIT_NDC = 0.97;

export class CameraRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 200);
  private readonly probe = new PerspectiveCamera(FOV, 1, 0.5, 400);
  private readonly corner = new Vector3();
  private readonly goal = { x: 0, z: 0, distance: 30 };
  private readonly view = { x: 0, z: 0, distance: 30 };
  private bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
  private maxDistance = 60;
  private width = 1;
  private height = 1;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragged = false;
  /** The person has moved the camera (so it is no longer re-fitted automatically). */
  private touched = false;
  private pinchDistance = 0;
  private readonly keys = new Set<string>();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly ray = new Raycaster();
  private disposers: (() => void)[] = [];

  constructor(private readonly element: HTMLElement) {
    this.attach();
  }

  /** Fits the whole office in view and limits pan and zoom to it. */
  setLayout(layout: OfficeLayout, snap: boolean): void {
    this.bounds = layout.bounds;
    this.maxDistance = this.fitDistance() * 1.25;
    if (snap || !this.touched) {
      // Until the person moves the camera, keep the whole office in view as it grows.
      this.goal.x = this.centre().x;
      this.goal.z = this.centre().z;
      this.goal.distance = this.fitDistance();
      if (snap) {
        this.view.x = this.goal.x;
        this.view.z = this.goal.z;
        this.view.distance = this.goal.distance;
      }
    } else {
      this.goal.distance = Math.min(this.goal.distance, this.maxDistance);
      this.clamp();
    }
  }

  /** The middle of the floor: the office is deeper at the front since spec 036, so it is not the origin. */
  private centre(): { x: number; z: number } {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
  }

  /**
   * How far the camera must stand to keep the whole floor, and the top of the
   * back wall, on screen. The camera is tilted, so the half of the office nearest
   * to it takes more of the screen than the far half: a formula that treats the
   * floor as symmetric around the target clips the front once it is deep (spec
   * 036 made it deeper). The distance is found by projecting the corners, so it
   * holds for any size and aspect ratio.
   */
  fitDistance(): number {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const centre = this.centre();
    const margin = 1;
    const corners = [
      [minX - margin, 0, minZ - margin],
      [maxX + margin, 0, minZ - margin],
      [minX - margin, 0, maxZ + margin],
      [maxX + margin, 0, maxZ + margin],
      [minX - margin, WALL_TOP, minZ - margin],
      [maxX + margin, WALL_TOP, minZ - margin],
    ] as const;
    const probe = this.probe;
    probe.aspect = this.width / this.height;
    probe.updateProjectionMatrix();
    const fits = (distance: number) => {
      probe.position.set(
        centre.x,
        distance * Math.sin(ELEVATION),
        centre.z + distance * Math.cos(ELEVATION),
      );
      probe.lookAt(centre.x, 0, centre.z);
      probe.updateMatrixWorld();
      return corners.every(([x, y, z]) => {
        this.corner.set(x, y, z).project(probe);
        return (
          Math.abs(this.corner.x) <= FIT_NDC &&
          Math.abs(this.corner.y) <= FIT_NDC
        );
      });
    };
    let low = MIN_DISTANCE + 2;
    let high = 400;
    if (fits(low)) return low;
    for (let i = 0; i < 30; i += 1) {
      const mid = (low + high) / 2;
      if (fits(mid)) high = mid;
      else low = mid;
    }
    return high;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.maxDistance = this.fitDistance() * 1.25;
  }

  /** Eases the camera to a point (a selected robot). */
  focusOn(x: number, z: number): void {
    this.touched = true;
    this.goal.x = x;
    this.goal.z = z;
    this.goal.distance = MathUtils.clamp(
      Math.min(this.goal.distance, FOCUS_DISTANCE),
      MIN_DISTANCE,
      this.maxDistance,
    );
    this.clamp();
  }

  /** Back to the view of the whole office. */
  reset(): void {
    this.touched = false;
    this.goal.x = this.centre().x;
    this.goal.z = this.centre().z;
    this.goal.distance = this.fitDistance();
  }

  zoomBy(factor: number): void {
    this.touched = true;
    this.goal.distance = MathUtils.clamp(
      this.goal.distance * factor,
      MIN_DISTANCE,
      this.maxDistance,
    );
    this.clamp();
  }

  /** Whether the last pointer gesture was a drag (so the engine does not treat it as a click). */
  get wasDrag(): boolean {
    return this.dragged;
  }

  update(dt: number): void {
    const speed = this.goal.distance * 0.9 * dt;
    let dx = 0;
    let dz = 0;
    if (this.keys.has("arrowleft") || this.keys.has("a")) dx -= 1;
    if (this.keys.has("arrowright") || this.keys.has("d")) dx += 1;
    if (this.keys.has("arrowup") || this.keys.has("w")) dz -= 1;
    if (this.keys.has("arrowdown") || this.keys.has("s")) dz += 1;
    if (dx || dz) {
      this.goal.x += dx * speed;
      this.goal.z += dz * speed;
      this.clamp();
    }
    const k = 1 - Math.exp(-dt * 9);
    this.view.x += (this.goal.x - this.view.x) * k;
    this.view.z += (this.goal.z - this.view.z) * k;
    this.view.distance += (this.goal.distance - this.view.distance) * k;
    this.place();
  }

  private place(): void {
    const { x, z, distance } = this.view;
    this.camera.position.set(
      x,
      distance * Math.sin(ELEVATION),
      z + distance * Math.cos(ELEVATION),
    );
    this.camera.lookAt(x, 0, z);
    this.camera.updateMatrixWorld();
  }

  private clamp(): void {
    const m = 1.5;
    this.goal.x = MathUtils.clamp(
      this.goal.x,
      this.bounds.minX - m,
      this.bounds.maxX + m,
    );
    this.goal.z = MathUtils.clamp(
      this.goal.z,
      this.bounds.minZ - m,
      this.bounds.maxZ + m,
    );
  }

  /** Ground point under a screen position, for zoom-to-cursor. */
  private groundAt(px: number, py: number, out: Vector3): boolean {
    const rect = this.element.getBoundingClientRect();
    const ndc = new Vector2(
      ((px - rect.left) / rect.width) * 2 - 1,
      -((py - rect.top) / rect.height) * 2 + 1,
    );
    this.ray.setFromCamera(ndc, this.camera);
    return this.ray.ray.intersectPlane(this.ground, out) !== null;
  }

  private panByPixels(dxPx: number, dyPx: number): void {
    const worldPerPx =
      (2 * this.goal.distance * Math.tan(MathUtils.degToRad(FOV) / 2)) /
      this.height;
    this.goal.x -= dxPx * worldPerPx;
    this.goal.z -= (dyPx * worldPerPx) / Math.sin(ELEVATION);
    this.clamp();
    // Dragging should feel direct: do not ease behind the pointer.
    this.view.x = this.goal.x;
    this.view.z = this.goal.z;
  }

  private attach(): void {
    const el = this.element;
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      handler: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      el.addEventListener(type, handler, options);
      this.disposers.push(() => el.removeEventListener(type, handler));
    };

    on("pointerdown", (e) => {
      this.touched = true;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.dragged = false;
        this.dragTravel = 0;
      }
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinchDistance = Math.hypot(
          (a?.x ?? 0) - (b?.x ?? 0),
          (a?.y ?? 0) - (b?.y ?? 0),
        );
        this.dragged = true;
      }
      el.setPointerCapture?.(e.pointerId);
    });
    on("pointermove", (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      this.pointers.set(e.pointerId, next);
      if (this.pointers.size === 1) {
        this.dragTravel += Math.hypot(next.x - prev.x, next.y - prev.y);
        // A press only becomes a drag after a real movement, so clicks stay clicks.
        if (!this.dragged && this.dragTravel >= DRAG_THRESHOLD_PX)
          this.dragged = true;
        if (this.dragged) this.panByPixels(next.x - prev.x, next.y - prev.y);
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const distance = Math.hypot(
          (a?.x ?? 0) - (b?.x ?? 0),
          (a?.y ?? 0) - (b?.y ?? 0),
        );
        if (this.pinchDistance > 0 && distance > 0) {
          this.zoomBy(this.pinchDistance / distance);
        }
        this.pinchDistance = distance;
        this.panByPixels((next.x - prev.x) / 2, (next.y - prev.y) / 2);
      }
    });
    const release = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      el.releasePointerCapture?.(e.pointerId);
    };
    on("pointerup", release);
    on("pointercancel", release);

    on(
      "wheel",
      (e) => {
        e.preventDefault();
        this.touched = true;
        const before = new Vector3();
        const hasBefore = this.groundAt(e.clientX, e.clientY, before);
        const factor = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0014));
        this.goal.distance = MathUtils.clamp(
          this.goal.distance * factor,
          MIN_DISTANCE,
          this.maxDistance,
        );
        // Keep the point under the cursor in place while zooming.
        if (hasBefore) {
          const saved = { ...this.view };
          this.view.x = this.goal.x;
          this.view.z = this.goal.z;
          this.view.distance = this.goal.distance;
          this.place();
          const after = new Vector3();
          if (this.groundAt(e.clientX, e.clientY, after)) {
            this.goal.x += before.x - after.x;
            this.goal.z += before.z - after.z;
            this.clamp();
          }
          this.view.x = saved.x;
          this.view.z = saved.z;
          this.view.distance = saved.distance;
          this.place();
        }
      },
      { passive: false },
    );

    on("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.touched = true;
      const key = e.key.toLowerCase();
      if (
        [
          "arrowleft",
          "arrowright",
          "arrowup",
          "arrowdown",
          "a",
          "d",
          "w",
          "s",
        ].includes(key)
      ) {
        this.keys.add(key);
        e.preventDefault();
      } else if (key === "+" || key === "=") {
        this.zoomBy(0.85);
      } else if (key === "-" || key === "_") {
        this.zoomBy(1 / 0.85);
      } else if (key === "0" || key === "home") {
        this.reset();
      }
    });
    on("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    on("blur", () => this.keys.clear());
  }

  private dragTravel = 0;

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
  }
}
