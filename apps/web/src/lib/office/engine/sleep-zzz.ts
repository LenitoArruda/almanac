import { Vector3, type Camera } from "three";
import type { PersonRig } from "./person-rig";

type Entry = {
  el: HTMLElement;
  /** Last transform written, so a still "Zzz" costs no style update. */
  css: string;
};

const STYLE_ID = "office-zzz-style";

/**
 * One stylesheet shared by every sleeper (spec 035): the rising, growing and
 * fading cycle is a CSS animation on `transform` and `opacity`, so it runs on
 * the compositor and costs no script per frame, however many people sleep.
 * Reduced motion holds a still frame of the same letters.
 */
const CSS = `
.office-zzz{position:absolute;left:0;top:0;width:2.6rem;height:3.2rem;pointer-events:none;will-change:transform}
.office-zzz>span{position:absolute;left:50%;bottom:0;font:800 1.15rem/1 system-ui,sans-serif;color:#dbe4ff;
-webkit-text-stroke:3px #1b2440;paint-order:stroke fill;text-shadow:0 1px 4px rgba(0,0,0,.45);
opacity:0;transform:translate(-50%,0) scale(.5);
animation:office-zzz-rise 3s ease-in-out infinite;animation-delay:calc(var(--i)*1s)}
.office-zzz>span:nth-child(1){--x:-.5rem}
.office-zzz>span:nth-child(2){--x:.2rem}
.office-zzz>span:nth-child(3){--x:.8rem}
@keyframes office-zzz-rise{
0%{opacity:0;transform:translate(calc(-50% + var(--x)),0) scale(.5)}
18%{opacity:1}
70%{opacity:1}
100%{opacity:0;transform:translate(calc(-50% + var(--x)),-2.6rem) scale(1.45)}}
.office-zzz[data-reduced="true"]>span{animation:none;opacity:1;transform:translate(calc(-50% + var(--x)),calc(var(--i)*-.9rem)) scale(calc(.8 + var(--i)*.25))}
`;

/** Pixels from the head anchor to the bottom of the "Zzz". */
const LIFT_PX = 18;

/**
 * "Zzz" over the head of each sleeping person (spec 035): one page element per
 * sleeper in the scene's label layer, like the name plates and speech bubbles,
 * so the letters stay crisp and the same size at any camera distance (the
 * layer's `scale` shrinks them with the zoom). The element follows the head
 * anchor and is dropped as soon as the person wakes up or is removed, so a
 * waking agent leaves nothing behind. The stylesheet is shared and reference
 * counted: it is added with the first sleeper and removed with the last.
 */
export class SleepZzz {
  private readonly entries = new Map<string, Entry>();
  private readonly tmp = new Vector3();
  private reduced = false;
  private styled = false;

  constructor(private readonly layer: HTMLElement) {}

  /** How many people have "Zzz" on right now. */
  get size(): number {
    return this.entries.size;
  }

  /** Shows the "Zzz" for a sleeping person and takes it away otherwise. */
  set(id: string, asleep: boolean): void {
    const entry = this.entries.get(id);
    if (!asleep) {
      if (entry) this.remove(id);
      return;
    }
    if (entry) return;
    this.acquireStyle();
    const el = document.createElement("div");
    el.className = "office-zzz";
    el.setAttribute("aria-hidden", "true");
    el.dataset.reduced = String(this.reduced);
    el.style.transform = "translate(-9999px, -9999px)";
    ["Z", "z", "z"].forEach((letter, i) => {
      const span = document.createElement("span");
      span.textContent = letter;
      span.style.setProperty("--i", String(i));
      el.append(span);
    });
    this.layer.append(el);
    this.entries.set(id, { el, css: "" });
  }

  /** `prefers-reduced-motion`: the same letters, held still. */
  setReduced(reduced: boolean): void {
    this.reduced = reduced;
    for (const { el } of this.entries.values())
      el.dataset.reduced = String(reduced);
  }

  remove(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.el.remove();
    this.entries.delete(id);
    if (this.entries.size === 0) this.releaseStyle();
  }

  /** Follows each sleeper's head; `scale` shrinks the "Zzz" with the zoom. */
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
    this.releaseStyle();
  }

  private acquireStyle(): void {
    if (this.styled) return;
    this.styled = true;
    const doc = this.layer.ownerDocument;
    const existing = doc.getElementById(STYLE_ID);
    if (existing) {
      existing.dataset.users = String(
        Number(existing.dataset.users ?? "0") + 1,
      );
      return;
    }
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    style.dataset.users = "1";
    style.textContent = CSS;
    doc.head.append(style);
  }

  private releaseStyle(): void {
    if (!this.styled) return;
    this.styled = false;
    const style = this.layer.ownerDocument.getElementById(STYLE_ID);
    if (!style) return;
    const users = Number(style.dataset.users ?? "1") - 1;
    if (users <= 0) style.remove();
    else style.dataset.users = String(users);
  }
}
