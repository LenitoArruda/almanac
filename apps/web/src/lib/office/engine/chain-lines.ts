import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import type { ChainLink } from "@/lib/live-agents";
import {
  pulseFrame,
  type ChainPulse,
  type PulseFeed,
  type PulseFrame,
} from "../chain";
import type { OfficeEngine } from "./engine";
import type { SceneTheme } from "./materials";

/**
 * Chain lines and pulses (spec 029), drawn into `engine.layers.overlay` and
 * updated by an engine frame hook. It never touches the robots: it only reads
 * `engine.robotPosition(id)` every frame, so it keeps following a robot that
 * walks (spec 028). One ribbon per enabled "Agent" trigger, discreet until a
 * trigger fires or one of its two agents is selected.
 */

const SEGMENTS = 24;
/** Height of the line at the robots' bodies and how far the arc rises between them. */
const BODY_Y = 0.55;
const ARC_RISE = 0.7;
const HALF_WIDTH = 0.045;
const IDLE_ALPHA = 0.28;
const SELECTED_ALPHA = 0.6;

const COLORS: Record<SceneTheme, Record<"idle" | "ok" | "refused", number>> = {
  light: { idle: 0x4a5568, ok: 0x0d9f6e, refused: 0xd9480f },
  dark: { idle: 0xa7b0c0, ok: 0x34d399, refused: 0xff8a4c },
};

type Line = {
  link: ChainLink;
  mesh: Mesh;
  geometry: BufferGeometry;
  material: MeshBasicMaterial;
};

const tmpA = new Vector3();
const tmpB = new Vector3();
const tmpC = new Vector3();
const tmpP = new Vector3();
const tint = new Color();

/** Point of the arc at `t` between `a` and `b` (a bent line, so A>B and B>A do not overlap). */
function arcPoint(a: Vector3, b: Vector3, t: number, out: Vector3): Vector3 {
  tmpC.copy(a).lerp(b, 0.5);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz) || 1;
  // Bend sideways (to the right of the direction of the chain), proportional to its length.
  const bend = Math.min(1.6, length * 0.18);
  tmpC.x += (-dz / length) * bend;
  tmpC.z += (dx / length) * bend;
  tmpC.y += ARC_RISE;
  const u = 1 - t;
  return out
    .set(0, 0, 0)
    .addScaledVector(a, u * u)
    .addScaledVector(tmpC, 2 * u * t)
    .addScaledVector(b, t * t);
}

export class ChainLines {
  private readonly group = new Group();
  private readonly lines = new Map<string, Line>();
  private readonly pulses: ChainPulse[] = [];
  private readonly head: Mesh;
  private readonly mark: Mesh;
  private readonly sphere = new SphereGeometry(1, 16, 12);
  private readonly headMaterial = new MeshBasicMaterial({
    transparent: true,
    toneMapped: false,
  });
  private readonly markMaterial = new MeshBasicMaterial({
    transparent: true,
    toneMapped: false,
  });
  private readonly unsubscribe: Array<() => void> = [];
  private readonly motion: MediaQueryList | null;
  private theme: SceneTheme;
  private selected: string | null = null;
  private disposed = false;

  constructor(
    private readonly engine: OfficeEngine,
    feed: PulseFeed,
    theme: SceneTheme,
  ) {
    this.theme = theme;
    this.group.name = "chain-lines";
    this.head = new Mesh(this.sphere, this.headMaterial);
    this.mark = new Mesh(this.sphere, this.markMaterial);
    this.head.visible = false;
    this.mark.visible = false;
    this.head.renderOrder = 6;
    this.mark.renderOrder = 6;
    this.group.add(this.head, this.mark);
    engine.layers.overlay.add(this.group);
    this.motion =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    this.unsubscribe.push(
      engine.addFrameHook(() => this.frame()),
      feed.subscribe((pulse) => this.pulses.push(pulse)),
    );
  }

  /** Creates, keeps or removes the lines so they match `links` exactly (CA1, CA2). */
  setLinks(links: readonly ChainLink[]): void {
    if (this.disposed) return;
    const wanted = new Set(links.map((link) => link.id));
    for (const [id, line] of this.lines) {
      if (wanted.has(id)) continue;
      this.removeLine(line);
      this.lines.delete(id);
    }
    for (const link of links) {
      if (this.lines.has(link.id)) continue;
      this.lines.set(link.id, this.createLine(link));
    }
  }

  setSelected(id: string | null): void {
    this.selected = id;
  }

  setTheme(theme: SceneTheme): void {
    this.theme = theme;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.unsubscribe) off();
    for (const line of this.lines.values()) this.removeLine(line);
    this.lines.clear();
    this.engine.layers.overlay.remove(this.group);
    this.sphere.dispose();
    this.headMaterial.dispose();
    this.markMaterial.dispose();
  }

  private createLine(link: ChainLink): Line {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array((SEGMENTS + 1) * 2 * 3), 3),
    );
    // Alpha grows toward the target, so a still line also shows its direction.
    geometry.setAttribute(
      "color",
      new BufferAttribute(new Float32Array((SEGMENTS + 1) * 2 * 4), 4),
    );
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i += 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(index);
    const material = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: DoubleSide,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.visible = false;
    this.group.add(mesh);
    return { link, mesh, geometry, material };
  }

  private removeLine(line: Line): void {
    this.group.remove(line.mesh);
    line.geometry.dispose();
    line.material.dispose();
  }

  private frame(): void {
    const now = Date.now();
    const reduced = this.motion?.matches ?? false;

    // The strongest active pulse per line, plus the moving head and marks of every pulse.
    const frames = new Map<string, PulseFrame & { reaches: boolean }>();
    this.head.visible = false;
    this.mark.visible = false;
    let headDrawn = false;
    let markDrawn = false;
    for (let i = this.pulses.length - 1; i >= 0; i -= 1) {
      const pulse = this.pulses[i]!;
      const f = pulseFrame(pulse, now, reduced);
      if (f.done) {
        this.pulses.splice(i, 1);
        continue;
      }
      const id = `${pulse.originId}>${pulse.targetId}`;
      const line = this.lines.get(id);
      const a = this.engine.robotPosition(pulse.originId);
      const b = this.engine.robotPosition(pulse.targetId);
      if (!line || !a || !b) continue;
      const known = frames.get(id);
      if (!known || known.highlight < f.highlight) {
        frames.set(id, { ...f, reaches: pulse.reaches });
      }
      tmpA.copy(a);
      tmpB.copy(b);
      tmpA.y += BODY_Y;
      tmpB.y += BODY_Y;
      const palette = COLORS[this.theme];
      if (f.position !== null && !headDrawn) {
        // Only one moving head is drawn at a time; the pulses are short and in order.
        arcPoint(tmpA, tmpB, f.position, tmpP);
        this.head.position.copy(tmpP);
        this.head.scale.setScalar(0.16);
        this.headMaterial.color.set(
          pulse.reaches ? palette.ok : palette.refused,
        );
        this.headMaterial.opacity = 1;
        this.head.visible = true;
        headDrawn = true;
      }
      if (f.arrival > 0 && !markDrawn) {
        this.mark.position.copy(tmpB);
        this.mark.scale.setScalar(0.2 + (1 - f.arrival) * 0.5);
        this.markMaterial.color.set(palette.ok);
        this.markMaterial.opacity = f.arrival * 0.8;
        this.mark.visible = true;
        markDrawn = true;
      } else if (f.stopMark > 0 && !markDrawn) {
        arcPoint(tmpA, tmpB, 0.55, tmpP);
        this.mark.position.copy(tmpP);
        this.mark.scale.setScalar(0.12 + (1 - f.stopMark) * 0.18);
        this.markMaterial.color.set(palette.refused);
        this.markMaterial.opacity = f.stopMark * 0.9;
        this.mark.visible = true;
        markDrawn = true;
      }
    }

    for (const line of this.lines.values()) {
      this.drawLine(line, frames.get(line.link.id) ?? null);
    }
  }

  private drawLine(
    line: Line,
    active: (PulseFrame & { reaches: boolean }) | null,
  ): void {
    const a = this.engine.robotPosition(line.link.originId);
    const b = this.engine.robotPosition(line.link.targetId);
    if (!a || !b) {
      line.mesh.visible = false;
      return;
    }
    line.mesh.visible = true;
    tmpA.copy(a);
    tmpB.copy(b);
    tmpA.y += BODY_Y;
    tmpB.y += BODY_Y;

    const palette = COLORS[this.theme];
    const touchesSelection =
      this.selected !== null &&
      (this.selected === line.link.originId ||
        this.selected === line.link.targetId);
    const base = touchesSelection ? SELECTED_ALPHA : IDLE_ALPHA;
    const highlight = active?.highlight ?? 0;
    const color = tint.set(
      highlight > 0
        ? active?.reaches
          ? palette.ok
          : palette.refused
        : palette.idle,
    );
    const width = HALF_WIDTH * (1 + highlight * 0.8);

    const position = line.geometry.getAttribute("position") as BufferAttribute;
    const colors = line.geometry.getAttribute("color") as BufferAttribute;
    for (let i = 0; i <= SEGMENTS; i += 1) {
      const t = i / SEGMENTS;
      arcPoint(tmpA, tmpB, t, tmpP);
      // Sideways offset in the ground plane, perpendicular to the chord.
      const dx = tmpB.x - tmpA.x;
      const dz = tmpB.z - tmpA.z;
      const length = Math.hypot(dx, dz) || 1;
      const ox = (-dz / length) * width;
      const oz = (dx / length) * width;
      position.setXYZ(i * 2, tmpP.x + ox, tmpP.y, tmpP.z + oz);
      position.setXYZ(i * 2 + 1, tmpP.x - ox, tmpP.y, tmpP.z - oz);
      const alpha = Math.min(1, base * (0.35 + 0.65 * t) + highlight * 0.7);
      colors.setXYZW(i * 2, color.r, color.g, color.b, alpha);
      colors.setXYZW(i * 2 + 1, color.r, color.g, color.b, alpha);
    }
    position.needsUpdate = true;
    colors.needsUpdate = true;
  }
}
