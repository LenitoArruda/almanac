import { AnimationClip, Group } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loadGltf = vi.fn();
const loadTexture = vi.fn();

vi.mock("three/addons/loaders/GLTFLoader.js", () => ({
  GLTFLoader: class {
    loadAsync = loadGltf;
  },
}));
vi.mock("three", async (importOriginal) => {
  const three = await importOriginal<typeof import("three")>();
  return {
    ...three,
    TextureLoader: class {
      loadAsync = loadTexture;
    },
  };
});

const { PersonAssets } = await import("./person-assets");

describe("PersonAssets (CA6)", () => {
  beforeEach(() => {
    loadGltf.mockReset();
    loadTexture.mockReset();
  });

  it("fails soft: a missing model is a state, never an exception", async () => {
    loadGltf.mockRejectedValue(new Error("404"));
    loadTexture.mockRejectedValue(new Error("404"));
    const assets = new PersonAssets("/none/");
    expect(assets.state).toBe("idle");
    const done = assets.load();
    expect(assets.state).toBe("loading");
    await expect(done).resolves.toBeUndefined();
    expect(assets.state).toBe("failed");
    expect(assets.ready).toBe(false);
    expect(assets.bodies.size).toBe(0);
  });

  it("loads once, however many times it is asked", async () => {
    loadGltf.mockRejectedValue(new Error("offline"));
    loadTexture.mockRejectedValue(new Error("offline"));
    const assets = new PersonAssets("/none/");
    await Promise.all([assets.load(), assets.load()]);
    const first = loadGltf.mock.calls.length;
    await assets.load();
    expect(loadGltf.mock.calls.length).toBe(first);
  });

  it("is not ready without the clips, even if the bodies came", async () => {
    // Bodies carry no skinned mesh here, so the required part fails as a whole.
    loadGltf.mockResolvedValue({ scene: new Group(), animations: [] });
    loadTexture.mockRejectedValue(new Error("404"));
    const assets = new PersonAssets("/none/");
    await assets.load();
    expect(assets.state).toBe("failed");
  });

  it("asks for the files under the base it was given, from the people folder", async () => {
    loadGltf.mockRejectedValue(new Error("404"));
    loadTexture.mockRejectedValue(new Error("404"));
    await new PersonAssets("/x/office/people/").load();
    const urls = loadGltf.mock.calls.map((c) => String(c[0]));
    expect(urls).toContain("/x/office/people/characters/female.glb");
    expect(urls).toContain("/x/office/people/characters/male.glb");
    expect(urls).toContain("/x/office/people/animations/people-clips.glb");
    expect(urls.some((u) => u.includes("hair/Hair_Long.glb"))).toBe(true);
  });

  it("does not turn ready after being disposed", async () => {
    loadGltf.mockResolvedValue({
      scene: new Group(),
      animations: [new AnimationClip("x", 1, [])],
    });
    loadTexture.mockRejectedValue(new Error("404"));
    const assets = new PersonAssets("/none/");
    const done = assets.load();
    assets.dispose();
    await done;
    expect(assets.state).not.toBe("ready");
  });
});
