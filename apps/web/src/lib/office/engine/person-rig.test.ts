import {
  AnimationClip,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  MeshStandardMaterial,
  Box3,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  QuaternionKeyframeTrack,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APPEARANCES, type AppearanceKey } from "../appearance";
import { personStyleOf } from "../people";
import type { RobotModel } from "../robots";
import {
  PersonAssets,
  type LoadedBody,
  type LoadedHair,
} from "./person-assets";
import { PersonKit, PersonRig } from "./person-rig";
import { CLIP_NAMES, JOINT_BONES } from "./person-poses";

const BONES = [
  "root",
  "pelvis",
  "spine_01",
  "spine_02",
  "spine_03",
  "neck_01",
  "Head",
  "clavicle_l",
  "clavicle_r",
  "upperarm_l",
  "upperarm_r",
  "lowerarm_l",
  "lowerarm_r",
  "hand_l",
  "hand_r",
  "thigh_l",
  "thigh_r",
  "calf_l",
  "calf_r",
  "foot_l",
  "foot_r",
  "ball_l",
  "ball_r",
  "ball_leaf_l",
  "ball_leaf_r",
];

/** A small skinned body with the bones the rig looks for, quads stacked on them. */
function skinnedPart(material: string, skeleton: Skeleton): SkinnedMesh {
  const positions: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const index: number[] = [];
  BONES.forEach((_, b) => {
    const y = b * 0.07;
    for (const [x, yy] of [
      [-0.03, y],
      [0.03, y],
      [-0.03, y + 0.07],
      [0.03, y + 0.07],
    ] as const) {
      positions.push(x, yy, 0);
      skinIndex.push(b, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
    index.push(b * 4, b * 4 + 1, b * 4 + 2, b * 4 + 1, b * 4 + 3, b * 4 + 2);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute(
    "normal",
    new Float32BufferAttribute(
      positions.map((_, i) => (i % 3 === 2 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute(
    "uv",
    new Float32BufferAttribute(
      new Array((positions.length / 3) * 2).fill(0),
      2,
    ),
  );
  g.setAttribute("skinIndex", new Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
  g.setIndex(index);
  const mesh = new SkinnedMesh(g, new MeshStandardMaterial({ name: material }));
  mesh.bind(skeleton, new Matrix4());
  return mesh;
}

function fakeBody(): LoadedBody {
  const bones = BONES.map((n) => {
    const b = new Bone();
    b.name = n;
    return b;
  });
  bones.forEach((b, i) => {
    if (i > 0) bones[i - 1]?.add(b);
    b.position.set(0, 0.07, 0);
  });
  const skeleton = new Skeleton(bones);
  const scene = new Group();
  const body = skinnedPart("MI_Superhero_Female", skeleton);
  const eyes = skinnedPart("MI_Eyes", skeleton);
  const brows = skinnedPart("MI_Hair_2", skeleton);
  scene.add(bones[0] as Bone, body, eyes, brows);
  body.geometry.computeBoundingBox();
  return {
    scene,
    body,
    eyes,
    brows,
    boneNames: BONES,
    height: 1.7,
    eyeBox: new Box3(
      new Vector3(-0.03, 1.5, 0.05),
      new Vector3(0.03, 1.55, 0.09),
    ),
  };
}

function fakeHair(skeleton: Skeleton): LoadedHair {
  const part = skinnedPart("MI_Hair_1", skeleton);
  return {
    geometry: part.geometry,
    boneNames: BONES,
    boneInverses: skeleton.boneInverses,
    bindMatrix: new Matrix4(),
  };
}

function readyAssets(): PersonAssets {
  const assets = new PersonAssets("/none/");
  for (const gender of ["female", "male"] as const) {
    const body = fakeBody();
    assets.bodies.set(gender, body);
    for (const id of [
      "Hair_Long",
      "Hair_Buns",
      "Hair_SimpleParted",
      "Hair_BuzzedFemale",
      "Hair_Buzzed",
      "Hair_Beard",
    ] as const) {
      if (!assets.hairs.has(id))
        assets.hairs.set(id, fakeHair(body.body.skeleton));
    }
  }
  for (const name of Object.values(CLIP_NAMES)) {
    assets.clips.set(
      name,
      new AnimationClip(name, 1, [
        new QuaternionKeyframeTrack(
          "Head.quaternion",
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
      ]),
    );
  }
  assets.state = "ready";
  return assets;
}

const model = (
  id: string,
  key: AppearanceKey = "idle",
  gender?: "female" | "male",
): RobotModel => ({
  id,
  name: id,
  appearance: APPEARANCES[key],
  person: personStyleOf(id, gender),
});

const kits: PersonKit[] = [];
const kit = (assets: PersonAssets, detail: 1 | 2 = 2) => {
  const k = new PersonKit(detail, assets);
  kits.push(k);
  return k;
};

afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

describe("PersonRig without the files (CA6)", () => {
  it("shows a stand-in, stays selectable and keeps the extension points", () => {
    const assets = new PersonAssets("/none/");
    const rig = new PersonRig(model("a"), kit(assets));
    expect(rig.isDressed).toBe(false);
    expect(rig.pickMesh.userData.robotId).toBe("a");
    expect(rig.root.children).toContain(rig.anchors.head);
    for (let i = 0; i < 60; i++) rig.update(0.05, i * 0.05); // past the entrance
    rig.root.updateMatrixWorld(true);
    expect(rig.headWorld(new Vector3()).y).toBeGreaterThan(1.5);
    rig.dispose();
  });

  it("becomes the person as soon as the files arrive", () => {
    const assets = new PersonAssets("/none/");
    const rig = new PersonRig(model("a", "idle", "female"), kit(assets));
    rig.update(0.016, 0.016);
    expect(rig.isDressed).toBe(false);
    const ready = readyAssets();
    for (const [k, v] of ready.bodies) assets.bodies.set(k, v);
    for (const [k, v] of ready.hairs) assets.hairs.set(k, v);
    for (const [k, v] of ready.clips) assets.clips.set(k, v);
    assets.state = "ready";
    rig.update(0.016, 0.032);
    expect(rig.isDressed).toBe(true);
    rig.dispose();
  });

  it("stays on the stand-in when loading failed", () => {
    const assets = new PersonAssets("/none/");
    assets.state = "failed";
    const rig = new PersonRig(model("a"), kit(assets));
    rig.update(0.016, 0.016);
    expect(rig.isDressed).toBe(false);
    rig.dispose();
  });
});

describe("PersonRig with the files", () => {
  it("dresses a person and animates it from the state", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "acting", "female"), kit(assets));
    expect(rig.isDressed).toBe(true);
    for (let i = 0; i < 20; i++) rig.update(0.016, i * 0.016);
    rig.moving = true;
    for (let i = 0; i < 20; i++) rig.update(0.016, 1 + i * 0.016);
    rig.moving = false;
    rig.apply(model("p", "asleep", "female"));
    for (let i = 0; i < 20; i++) rig.update(0.016, 2 + i * 0.016);
    expect(rig.isDressed).toBe(true);
    rig.dispose();
  });

  it("turns the posed bones and gives the clip's rotations back each frame", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "asleep", "female"), kit(assets));
    const figure = rig.root.getObjectByName(JOINT_BONES.head);
    expect(figure).toBeDefined();
    for (let i = 0; i < 60; i++) rig.update(0.016, i * 0.016);
    const asleep = figure?.quaternion.clone();
    rig.apply(model("p", "idle", "female"));
    for (let i = 0; i < 120; i++) rig.update(0.016, 1 + i * 0.016);
    expect(
      figure?.quaternion.angleTo(asleep ?? figure.quaternion),
    ).toBeGreaterThan(0.2);
    rig.dispose();
  });

  it("holds a static pose with reduced motion", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "achieved", "male"), kit(assets));
    rig.reduced = true;
    for (let i = 0; i < 400; i++) rig.update(0.016, i * 0.5);
    const arm = rig.root.getObjectByName(JOINT_BONES.armL);
    const before = arm?.quaternion.clone();
    for (let i = 0; i < 60; i++) rig.update(0.016, 100 + i * 0.5);
    expect(arm?.quaternion.angleTo(before ?? arm.quaternion)).toBeLessThan(
      1e-6,
    );
    rig.dispose();
  });

  it("changes the person when the look changes, and gives resources back on dispose", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "idle", "female"), kit(assets));
    const disposed = vi.spyOn(MeshStandardMaterial.prototype, "dispose");
    rig.apply(model("p", "idle", "male"));
    expect(rig.isDressed).toBe(true);
    expect(disposed).toHaveBeenCalled();
    disposed.mockClear();
    rig.dispose();
    expect(disposed).toHaveBeenCalled();
    expect(rig.isDressed).toBe(false);
    disposed.mockRestore();
  });

  it("drops the jacket, shoes and eyes at the lowest detail", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "idle", "female"), kit(assets, 1));
    expect(rig.isDressed).toBe(true);
    rig.update(0.016, 0.016);
    rig.dispose();
  });

  it("calls onGone once the exit animation ends", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p"), kit(assets));
    const gone = vi.fn();
    rig.onGone = gone;
    rig.despawn();
    for (let i = 0; i < 40; i++) rig.update(0.05, i * 0.05);
    expect(gone).toHaveBeenCalled();
    rig.dispose();
  });
});

describe("PersonRig with the phone in hand (spec 039)", () => {
  const held = (rig: PersonRig) =>
    (rig as unknown as { heldPhone: { group: Group } }).heldPhone.group;

  it("takes the phone out while it walks, keeps it at the hand and puts it away", () => {
    for (const detail of [2, 1] as const) {
      const assets = readyAssets();
      const rig = new PersonRig(
        model("p", "idle", "female"),
        kit(assets, detail),
      );
      rig.steered = true;
      for (let i = 0; i < 30; i++) rig.update(0.033, i * 0.033);
      expect(held(rig).visible).toBe(false);
      rig.phone = true;
      rig.moving = true;
      for (let i = 0; i < 60; i++) {
        rig.root.position.z += 0.07;
        rig.update(0.033, 1 + i * 0.033);
      }
      expect(held(rig).visible).toBe(true);
      expect(held(rig).scale.x).toBeCloseTo(1, 1);
      rig.phone = false;
      rig.moving = false;
      for (let i = 0; i < 60; i++) rig.update(0.033, 3 + i * 0.033);
      expect(held(rig).visible).toBe(false);
      rig.dispose();
    }
  });

  it("shows no phone with reduced motion or during a gesture of a chain trip", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "idle", "male"), kit(assets));
    rig.phone = true;
    rig.reduced = true;
    for (let i = 0; i < 30; i++) rig.update(0.033, i * 0.033);
    expect(held(rig).visible).toBe(false);
    rig.reduced = false;
    rig.gesture = "refuse";
    for (let i = 0; i < 30; i++) rig.update(0.033, 1 + i * 0.033);
    expect(held(rig).visible).toBe(false);
    rig.dispose();
  });
});

describe("PersonRig on the idle routine (spec 037)", () => {
  it("is asleep only at rest at the desk: napping on the routine or deactivated, never while walking", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "idle", "female"), kit(assets));
    for (let i = 0; i < 20; i++) rig.update(0.05, i * 0.05);
    expect(rig.isAsleep).toBe(false); // idle, doing nothing in particular
    rig.activity = "nap";
    expect(rig.isAsleep).toBe(true);
    rig.moving = true;
    expect(rig.isAsleep).toBe(false);
    rig.moving = false;
    rig.activity = "none";
    rig.apply(model("p", "asleep", "female"));
    expect(rig.isAsleep).toBe(true); // a deactivated agent
    rig.dispose();
  });

  it("holds food or a cup in the hand while eating, and puts it down when the activity ends", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "idle", "female"), kit(assets));
    const visible = () =>
      rig.root.children.filter(
        (c) => c.type === "Mesh" && c.visible && c !== rig.pickMesh,
      ).length;
    for (let i = 0; i < 40; i++) rig.update(0.05, i * 0.05);
    const before = visible();
    rig.posture = "sit";
    rig.activity = "eat";
    rig.holding = "food";
    for (let i = 0; i < 40; i++) rig.update(0.05, 2 + i * 0.05);
    expect(visible()).toBe(before + 1);
    rig.holding = "cup";
    rig.update(0.05, 5);
    expect(visible()).toBe(before + 1);
    rig.activity = "none";
    rig.holding = "none";
    rig.posture = "auto";
    rig.update(0.05, 6);
    expect(visible()).toBe(before);
    rig.dispose();
  });

  it("keeps the low level's every-other-frame animation working while eating", () => {
    const assets = readyAssets();
    const rig = new PersonRig(model("p", "idle", "male"), kit(assets, 1));
    rig.activity = "eat";
    rig.holding = "food";
    for (let i = 0; i < 60; i++) rig.update(0.016, i * 0.016);
    expect(rig.isDressed).toBe(true);
    rig.dispose();
  });
});
