import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KIT_MODELS } from "./scene-plan";

/**
 * CA6 of spec 036: every 3D asset the scene loads has a license on record. The
 * kit models come from the Kenney Furniture Kit (CC0); the other pieces are built
 * in code and need no credit, which `CREDITS.md` must say.
 */
const credits = readFileSync(
  path.resolve(import.meta.dirname, "../../../public/CREDITS.md"),
  "utf8",
);

describe("credits of the 3D assets (CA6)", () => {
  it("names the license of the kit and lists every model the scene loads", () => {
    expect(credits).toMatch(/Kenney Furniture Kit/);
    expect(credits).toMatch(/CC0/);
    for (const name of KIT_MODELS) {
      expect(credits, name).toContain(`\`${name}\``);
    }
  });

  it("says that the game tables, the television picture and the small things are built in code", () => {
    expect(credits).toMatch(/ping-pong/i);
    expect(credits).toMatch(/foosball/i);
    expect(credits).toMatch(/built in code/i);
  });
});
