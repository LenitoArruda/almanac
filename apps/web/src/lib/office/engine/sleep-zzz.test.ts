import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import type { PersonRig } from "./person-rig";
import { SleepZzz } from "./sleep-zzz";

const rigAt = (x: number) =>
  ({
    headWorld: (out: Vector3) => out.set(x, 2, 0),
  }) as unknown as PersonRig;

function setup() {
  const layer = document.createElement("div");
  document.body.append(layer);
  return { layer, zzz: new SleepZzz(layer) };
}

const styles = () => document.querySelectorAll("#office-zzz-style").length;

afterEach(() => {
  document.body.innerHTML = "";
  document.head
    .querySelectorAll("#office-zzz-style")
    .forEach((s) => s.remove());
});

describe("sleeping Zzz (spec 035)", () => {
  it("shows three letters for a sleeper and none for anyone else (CA1, CA4)", () => {
    const { layer, zzz } = setup();
    zzz.set("a", true);
    expect(layer.querySelectorAll(".office-zzz")).toHaveLength(1);
    expect(layer.querySelector(".office-zzz")?.textContent).toBe("Zzz");
    zzz.set("b", false);
    expect(zzz.size).toBe(1);
  });

  it("is idempotent while asleep and gone when the agent wakes (CA2)", () => {
    const { layer, zzz } = setup();
    zzz.set("a", true);
    zzz.set("a", true);
    expect(layer.children).toHaveLength(1);
    zzz.set("a", false);
    expect(layer.children).toHaveLength(0);
    zzz.set("a", true);
    expect(layer.children).toHaveLength(1);
  });

  it("holds still with reduced motion, also for sleepers already there (CA5)", () => {
    const { layer, zzz } = setup();
    zzz.set("a", true);
    zzz.setReduced(true);
    zzz.set("b", true);
    const els = [...layer.querySelectorAll<HTMLElement>(".office-zzz")];
    expect(els.map((e) => e.dataset.reduced)).toEqual(["true", "true"]);
    zzz.setReduced(false);
    expect(els.every((e) => e.dataset.reduced === "false")).toBe(true);
  });

  it("shares one stylesheet and frees it with the last sleeper (CA6)", () => {
    const { zzz } = setup();
    for (let i = 0; i < 30; i++) zzz.set(`a${i}`, true);
    expect(styles()).toBe(1);
    for (let i = 0; i < 30; i++) zzz.set(`a${i}`, false);
    expect(zzz.size).toBe(0);
    expect(styles()).toBe(0);
  });

  it("keeps the stylesheet while another instance still has sleepers", () => {
    const a = setup();
    const b = setup();
    a.zzz.set("x", true);
    b.zzz.set("y", true);
    a.zzz.dispose();
    expect(styles()).toBe(1);
    b.zzz.dispose();
    expect(styles()).toBe(0);
  });

  it("follows the head and hides off screen (CA3)", () => {
    const { layer, zzz } = setup();
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 2, 10);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld();
    zzz.set("a", true);
    zzz.set("b", true);
    zzz.update(
      new Map([
        ["a", rigAt(0)],
        ["b", rigAt(500)],
      ]),
      camera,
      800,
      600,
      0.8,
    );
    const [a, b] = [...layer.querySelectorAll<HTMLElement>(".office-zzz")];
    expect(a?.style.transform).toContain("translate(400px");
    expect(a?.style.transform).toContain("scale(0.8)");
    expect(b?.style.transform).toContain("-9999px");
  });

  it("drops everything on dispose", () => {
    const { layer, zzz } = setup();
    zzz.set("a", true);
    zzz.dispose();
    expect(layer.children).toHaveLength(0);
    expect(styles()).toBe(0);
  });
});
