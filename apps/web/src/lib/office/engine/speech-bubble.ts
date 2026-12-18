import { Vector3, type Camera } from "three";
import { sameBubble, type Bubble } from "../speech";
import type { PersonRig } from "./person-rig";

type Entry = {
  el: HTMLElement;
  primary: HTMLElement;
  secondary: HTMLElement;
  bubble: Bubble | null;
  /** Last transform written, so a still bubble costs no style update. */
  css: string;
};

/** Pixels between the glyph over the head and the bottom of the bubble. */
const LIFT_PX = 30;

/**
 * Speech bubbles over the robots (spec 028): one page element per robot in the
 * scene's label layer, like the name plates (the text stays crisp and can wrap).
 * The text is always set with `textContent`, never as markup. A bubble with
 * nothing to say fades out instead of vanishing and is dropped with its robot,
 * so a removed agent leaves nothing behind (CA6).
 */
export class SpeechBubbles {
  private readonly entries = new Map<string, Entry>();
  private readonly tmp = new Vector3();

  constructor(private readonly layer: HTMLElement) {}

  /** Sets what a robot says (`null` fades the bubble out). */
  set(id: string, bubble: Bubble | null): void {
    let entry = this.entries.get(id);
    if (!entry) {
      if (!bubble) return;
      entry = this.create();
      this.entries.set(id, entry);
    }
    if (sameBubble(entry.bubble, bubble)) return;
    entry.bubble = bubble;
    if (bubble) {
      entry.primary.textContent = bubble.primary;
      entry.secondary.textContent = bubble.secondary ?? "";
      entry.secondary.hidden = bubble.secondary === null;
      entry.el.dataset.tone = bubble.tone;
    }
    entry.el.dataset.visible = String(Boolean(bubble));
  }

  remove(id: string): void {
    this.entries.get(id)?.el.remove();
    this.entries.delete(id);
  }

  /** Follows each robot's head; `scale` shrinks the bubbles with the zoom, like the name plates. */
  update(
    rigs: ReadonlyMap<string, PersonRig>,
    camera: Camera,
    width: number,
    height: number,
    scale: number,
  ): void {
    for (const [id, entry] of this.entries) {
      const rig = rigs.get(id);
      if (!rig) continue;
      rig.headWorld(this.tmp);
      this.tmp.project(camera);
      const visible =
        this.tmp.z < 1 &&
        Math.abs(this.tmp.x) < 1.2 &&
        Math.abs(this.tmp.y) < 1.2;
      const px = Math.round((this.tmp.x * 0.5 + 0.5) * width);
      const py = Math.round((-this.tmp.y * 0.5 + 0.5) * height);
      const css = visible
        ? `translate(${px}px, ${py - LIFT_PX}px) translate(-50%, -100%) scale(${scale.toFixed(2)})`
        : "translate(-9999px, -9999px)";
      if (css !== entry.css) {
        entry.css = css;
        entry.el.style.transform = css;
      }
    }
  }

  dispose(): void {
    for (const id of [...this.entries.keys()]) this.remove(id);
  }

  private create(): Entry {
    const el = document.createElement("div");
    el.className =
      "pointer-events-none absolute left-0 top-0 w-max max-w-48 rounded-lg border border-line bg-surface/95 px-2.5 py-1.5 text-xs leading-snug text-ink opacity-0 shadow-md backdrop-blur-sm motion-safe:transition-opacity motion-safe:duration-300 data-[tone=final]:text-muted data-[visible=true]:opacity-100 data-[visible=true]:data-[tone=final]:opacity-70";
    el.style.willChange = "transform";
    el.style.transform = "translate(-9999px, -9999px)";
    el.dataset.visible = "false";
    el.dataset.tone = "live";
    const primary = document.createElement("p");
    primary.className = "line-clamp-2 font-medium";
    const secondary = document.createElement("p");
    secondary.className = "truncate text-[0.65rem] text-muted";
    secondary.hidden = true;
    el.append(primary, secondary);
    this.layer.append(el);
    return { el, primary, secondary, bubble: null, css: "" };
  }
}
