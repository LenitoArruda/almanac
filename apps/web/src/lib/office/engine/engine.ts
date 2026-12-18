import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Group,
  HalfFloatType,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  PMREMGenerator,
  Raycaster,
  RingGeometry,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type Material,
  type Texture,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import {
  assignDesks,
  buildLayout,
  desksNeeded,
  DESK_PITCH_X,
  type OfficeLayout,
} from "../layout";
import {
  effectivePreset,
  lower,
  type QualityLevel,
  type QualityPreset,
} from "../quality";
import { diffRobots, type RobotModel } from "../robots";
import { CameraRig } from "./camera-rig";
import { glyphPlateUrl } from "./glyphs";
import { AmbientSystem } from "./ambient";
import { buildFurniture, SEAT_OFFSET_Z, type Furniture } from "./furniture";
import { kitBaseUrl, loadKit, type GltfLoadFn, type KitLibrary } from "./kit";
import { Palette, type SceneTheme } from "./materials";
import { OfficeMaterials } from "./office-materials";
import { KIT_MODELS } from "../scene-plan";
import { MotionSystem } from "./motion-system";
import { PersonAssets } from "./person-assets";
import { PersonKit, PersonRig } from "./person-rig";
import { SleepZzz } from "./sleep-zzz";
import { buildStationFurniture } from "./station-furniture";
import type { MotionIntent } from "../motion";
import type { Trip } from "../chain-walk";

export type EngineOptions = {
  /** Receives the canvas; must have a size (the engine follows it). */
  container: HTMLElement;
  /** Absolutely positioned layer over the canvas for the name plates. */
  labels: HTMLElement;
  theme: SceneTheme;
  quality: QualityLevel;
  /** Lowers the level by itself when the frame rate stays low. */
  autoAdapt: boolean;
  onSelect: (id: string | null) => void;
  onContextLost: () => void;
  onStats?: (stats: {
    fps: number;
    calls: number;
    triangles: number;
    cpuMs: number;
  }) => void;
  /** The automatic mode lowered the level. */
  onAdapt?: (level: QualityLevel) => void;
  /** Replaces the loader of the furniture models (tests); the default fetches the glTF files. */
  loadModel?: GltfLoadFn;
};

export type FrameHook = (dt: number, time: number) => void;

type Label = {
  el: HTMLElement;
  name: HTMLElement;
  state: HTMLElement;
  dot: HTMLElement;
  glyph: HTMLImageElement;
};

const LOW_FPS = 42;
const ADAPT_SAMPLES = 4;
const WARMUP_S = 4;

/**
 * The 3D office (spec 027). It owns the renderer, the scene and the loop, and is
 * driven from React only through `update` (the robots), `setSelected`,
 * `setQuality` and `setTheme`: React never touches the scene graph.
 *
 * Extension points for the next slices (028 and 029):
 * - `layers.overlay`: an empty group for speech bubbles and chain lines.
 * - `addFrameHook`: per-frame callbacks (movement, pulses).
 * - `PersonRig.target`/`anchors.head` and `robotPosition(id)`: where a robot is
 *   going and where its bubble or line attaches.
 * - `OfficeLayout.stations`: more station kinds beyond desks.
 */
export class OfficeEngine {
  readonly layers = { overlay: new Group() };
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly rig: CameraRig;
  private readonly palette = new Palette();
  private readonly office = new OfficeMaterials();
  private readonly ambient = new AmbientSystem();
  private kitLibrary: KitLibrary | null = null;
  private readonly sun = new DirectionalLight(0xffffff, 2);
  private readonly hemi = new HemisphereLight(0xdfeaff, 0x806040, 0.4);
  private readonly selRing: Mesh;
  private readonly hoverRing: Mesh;
  private readonly ringGeo = new RingGeometry(0.94, 1, 64);
  private readonly pointer = new Vector2(-2, -2);
  private readonly ray = new Raycaster();
  private readonly hooks = new Set<FrameHook>();
  private readonly resizeObserver: ResizeObserver;
  private readonly disposers: (() => void)[] = [];
  private readonly rigs = new Map<string, PersonRig>();
  private readonly labels = new Map<string, Label>();
  private models = new Map<string, RobotModel>();
  private slots = new Map<string, number>();
  private layout: OfficeLayout = buildLayout(0);
  private furniture: Furniture | null = null;
  private readonly motion: MotionSystem;
  private reduced = false;
  private readonly zzz: SleepZzz;
  private readonly assets = new PersonAssets();
  private kit: PersonKit;
  private env: Texture | null = null;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private preset: QualityPreset;
  private level: QualityLevel;
  private autoAdapt: boolean;
  private theme: SceneTheme;
  private selected: string | null = null;
  private hovered: string | null = null;
  private pointerDirty = false;
  private width = 1;
  private height = 1;
  private raf = 0;
  private last = 0;
  private time = 0;
  private fpsFrames = 0;
  private fpsClock = 0;
  private cpuTotal = 0;
  private lowSamples = 0;
  private disposed = false;
  private framed = false;
  private readonly tmp = new Vector3();
  private readonly head = new Vector3();

  constructor(private readonly opts: EngineOptions) {
    this.theme = opts.theme;
    this.level = opts.quality;
    this.autoAdapt = opts.autoAdapt;
    this.preset = effectivePreset(this.level, 0);

    this.renderer = new WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.type = PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.style.cssText =
      "display:block;width:100%;height:100%;touch-action:none;outline:none";
    canvas.setAttribute("aria-hidden", "true");
    opts.container.prepend(canvas);

    const lost = (e: Event) => {
      e.preventDefault();
      opts.onContextLost();
    };
    canvas.addEventListener("webglcontextlost", lost);
    this.disposers.push(() =>
      canvas.removeEventListener("webglcontextlost", lost),
    );

    this.rig = new CameraRig(opts.container);
    this.zzz = new SleepZzz(opts.labels);
    this.motion = new MotionSystem(this.rigs, opts.labels, (id) =>
      this.slots.get(id),
    );
    this.kit = new PersonKit(this.preset.detail, this.assets);
    // The people files load on demand, here, and only with the office chunk (spec 030).
    void this.assets.load();

    // Image-based lighting for the PBR materials: the room environment ships with Three.js.
    const pmrem = new PMREMGenerator(this.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.env;

    this.scene.add(this.hemi, this.sun, this.sun.target, this.layers.overlay);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 3;

    const selMat = this.palette.ring;
    this.selRing = new Mesh(this.ringGeo, selMat);
    this.selRing.rotation.x = -Math.PI / 2;
    this.selRing.visible = false;
    this.hoverRing = new Mesh(this.ringGeo, this.palette.hoverRing);
    this.hoverRing.rotation.x = -Math.PI / 2;
    this.hoverRing.visible = false;
    this.scene.add(this.selRing, this.hoverRing);

    this.palette.setTheme(this.theme);
    this.office.setTheme(this.theme);
    this.applyTheme();
    this.rebuildFurniture(true);
    this.applyPreset();
    void this.loadFurniture();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(opts.container);
    this.resize();
    this.bindPointer();

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---- public API ---------------------------------------------------------

  /** Brings the scene to this set of robots: adds, removes and restyles only what changed. */
  update(robots: readonly RobotModel[]): void {
    const diff = diffRobots(this.models, robots);
    this.models = new Map(robots.map((r) => [r.id, r]));
    const previousSlots = this.slots;
    this.slots = assignDesks(
      previousSlots,
      robots.map((r) => r.id),
    );

    const needed = Math.max(robots.length, desksNeeded(this.slots));
    if (buildLayout(needed).capacity !== this.layout.capacity)
      this.rebuildFurniture(false, needed);

    for (const id of diff.removed) {
      const rig = this.rigs.get(id);
      rig?.despawn();
      this.motion.forget(id);
      const slot = previousSlots.get(id);
      if (slot !== undefined) this.dimDesk(slot);
      this.removeLabel(id);
      if (this.selected === id) this.setSelected(null);
    }
    for (const model of diff.added) this.addRig(model);
    for (const model of diff.changed) {
      const rig = this.rigs.get(model.id);
      if (!rig) continue;
      rig.apply(model);
      this.syncDesk(rig);
      this.syncLabel(model);
    }
    const next = effectivePreset(this.level, robots.length);
    if (next !== this.preset) this.applyPreset();
  }

  setSelected(id: string | null, focus = true): void {
    this.selected = id;
    const rig = id ? this.rigs.get(id) : undefined;
    this.selRing.visible = Boolean(rig);
    for (const [labelId, label] of this.labels) {
      label.el.dataset.selected = String(labelId === id);
    }
    if (rig && focus) {
      this.rig.focusOn(
        rig.root.position.x,
        rig.root.position.z + rig.deskFactor,
      );
    }
  }

  setQuality(level: QualityLevel, autoAdapt: boolean): void {
    this.autoAdapt = autoAdapt;
    this.lowSamples = 0;
    if (
      level === this.level &&
      effectivePreset(level, this.models.size) === this.preset
    )
      return;
    this.level = level;
    this.applyPreset();
  }

  setTheme(theme: SceneTheme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.palette.setTheme(theme);
    this.office.setTheme(theme);
    this.furniture?.setTheme(theme);
    this.applyTheme();
    this.refreshMaterials();
  }

  resetView(): void {
    this.rig.reset();
  }

  zoomBy(factor: number): void {
    this.rig.zoomBy(factor);
  }

  /** What each robot should do and say (stations and bubbles, spec 028). */
  setMotion(intents: ReadonlyMap<string, MotionIntent>): void {
    this.motion.setIntents(intents);
  }

  /** A chain trigger: the person of the origin walks to the target's (spec 034). */
  walkChain(trip: Trip): void {
    this.motion.walkTrip(trip);
  }

  /** `prefers-reduced-motion`: robots stay at their desks and nothing animates continuously. */
  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
    this.motion.setReduced(reduced);
    this.zzz.setReduced(reduced);
    for (const rig of this.rigs.values()) rig.reduced = reduced;
  }

  /** Where a robot is now, in world space (for lines and bubbles in 028/029). */
  robotPosition(id: string): Vector3 | null {
    const rig = this.rigs.get(id);
    return rig ? rig.root.getWorldPosition(new Vector3()) : null;
  }

  addFrameHook(hook: FrameHook): () => void {
    this.hooks.add(hook);
    return () => this.hooks.delete(hook);
  }

  get robotCount(): number {
    return this.rigs.size;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    for (const d of this.disposers) d();
    this.rig.dispose();
    for (const rig of this.rigs.values()) {
      rig.root.removeFromParent();
      rig.dispose();
    }
    this.rigs.clear();
    for (const id of [...this.labels.keys()]) this.removeLabel(id);
    this.zzz.dispose();
    this.furniture?.group.removeFromParent();
    this.furniture?.dispose();
    this.kitLibrary?.dispose();
    this.kitLibrary = null;
    this.office.dispose();
    this.motion.dispose();
    this.kit.dispose();
    this.assets.dispose();
    this.palette.dispose();
    this.ringGeo.dispose();
    this.composer?.dispose();
    this.env?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // ---- scene --------------------------------------------------------------

  private addRig(model: RobotModel): void {
    const rig = new PersonRig(model, this.kit);
    const slot = this.slots.get(model.id) ?? 0;
    this.place(rig, slot);
    rig.root.position.copy(rig.target);
    rig.onGone = () => {
      rig.root.removeFromParent();
      rig.dispose();
      if (this.rigs.get(model.id) === rig) this.rigs.delete(model.id);
    };
    // A robot that was told to leave and comes back (same id) is a new one.
    const old = this.rigs.get(model.id);
    if (old) old.onGone?.();
    this.rigs.set(model.id, rig);
    this.scene.add(rig.root);
    this.syncDesk(rig);
    this.addLabel(model);
  }

  private place(rig: PersonRig, slot: number): void {
    const s = this.layout.stations[slot];
    if (!s) return;
    rig.home.set(s.x, 0, s.z + SEAT_OFFSET_Z);
    rig.target.copy(rig.home);
  }

  private syncDesk(rig: PersonRig): void {
    const slot = this.slots.get(rig.model.id);
    if (slot === undefined) return;
    const desk = this.furniture?.desks[slot];
    if (!desk) return;
    const a = rig.model.appearance;
    desk.screen.emissive.setHex(a.color);
    desk.bar.emissive.setHex(a.color);
    desk.screen.emissiveIntensity = desk.bar.emissiveIntensity =
      a.pose === "sleep" ? 0.25 : a.active ? 1.8 : 0.9;
  }

  private dimDesk(slot: number): void {
    const desk = this.furniture?.desks[slot];
    if (!desk) return;
    desk.screen.emissive.setHex(0x000000);
    desk.bar.emissive.setHex(0x000000);
  }

  private rebuildFurniture(
    first: boolean,
    agentCount = this.models.size,
  ): void {
    this.layout = buildLayout(agentCount);
    this.buildFurnitureGroup();
    this.rig.setLayout(this.layout, first);
    this.motion.setLayout(this.layout);
    this.fitSun();
    for (const rig of this.rigs.values()) {
      const slot = this.slots.get(rig.model.id);
      if (slot !== undefined) this.place(rig, slot);
      this.syncDesk(rig);
    }
  }

  /**
   * Builds the furniture for the current layout and puts it in the scene in
   * place of the old one. The pieces come from the loaded kit, or are
   * procedural while it loads or when it could not load (CA6).
   */
  private buildFurnitureGroup(): void {
    if (this.furniture) {
      this.furniture.group.removeFromParent();
      this.furniture.dispose();
    }
    const base = buildFurniture(this.layout, this.palette, this.office, {
      kit: this.kitLibrary,
      level: this.preset.props,
    });
    // The shared stations (spec 028) live in the same group, so they come and go with the office.
    const stations = buildStationFurniture(
      this.layout.service,
      this.palette,
      this.office,
      base.ambient,
    );
    base.group.add(stations.group);
    base.setTheme(this.theme);
    this.furniture = {
      ...base,
      dispose: () => {
        base.dispose();
        stations.dispose();
      },
    };
    this.scene.add(this.furniture.group);
    this.ambient.setTargets(base.ambient);
  }

  /** Swaps only the furniture (same layout): routes and camera stay as they are, and screens are re-tinted. */
  private swapFurniture(): void {
    this.buildFurnitureGroup();
    for (const rig of this.rigs.values()) this.syncDesk(rig);
  }

  /**
   * Loads the furniture models in the background. The scene is already drawn
   * with procedural pieces, so a slow or failed load changes nothing visible
   * (CA6); when it succeeds the furniture is swapped for the detailed one.
   */
  private async loadFurniture(): Promise<void> {
    try {
      const library = await loadKit(KIT_MODELS, {
        baseUrl: kitBaseUrl(),
        load: this.opts.loadModel,
      });
      if (this.disposed || library.size === 0) {
        library.dispose();
        return;
      }
      this.kitLibrary = library;
      this.swapFurniture();
    } catch {
      // The procedural furniture stays.
    }
  }

  private fitSun(): void {
    const { minX, maxX, minZ, maxZ } = this.layout.bounds;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const radius = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 3;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(
      cx - radius * 0.55,
      radius * 1.15,
      cz + radius * 0.75,
    );
    const cam = this.sun.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = 1;
    cam.far = radius * 4;
    cam.updateProjectionMatrix();
    this.sun.target.updateMatrixWorld();
    this.palette.fitFloor(maxX - minX + 0.4, maxZ - minZ + 0.4);
    // Ring size follows the desk grid cell.
    this.selRing.scale.set(2.5, 3.0, 1);
    this.hoverRing.scale.set(2.5, 3.0, 1);
  }

  private applyTheme(): void {
    const dark = this.theme === "dark";
    this.scene.background = new Color(dark ? 0x0d1220 : 0xdfe6f1);
    this.sun.color.set(dark ? 0xa9bfff : 0xfff1dc);
    this.sun.intensity = dark ? 1.6 : 1.15;
    this.hemi.intensity = dark ? 0.3 : 0.3;
    this.scene.environmentIntensity = dark ? 0.45 : 0.42;
    this.renderer.toneMappingExposure = dark ? 1.1 : 0.85;
    // A bright theme has bright surfaces: only the really hot elements may glow.
    if (this.bloom) this.bloom.threshold = dark ? 1.15 : 1.6;
  }

  private refreshMaterials(): void {
    for (const m of this.palette.all() as Material[]) m.needsUpdate = true;
    for (const m of this.office.all()) m.needsUpdate = true;
  }

  // ---- quality ------------------------------------------------------------

  private applyPreset(): void {
    const preset = effectivePreset(this.level, this.models.size);
    const detailChanged = preset.detail !== this.kit.detail;
    const propsChanged = preset.props !== this.preset.props;
    this.preset = preset;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio),
    );
    this.renderer.shadowMap.enabled = preset.shadows;
    this.sun.castShadow = preset.shadows;
    if (this.sun.shadow.mapSize.x !== preset.shadowMapSize) {
      this.sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.palette.setReflections(preset.reflections);
    this.refreshMaterials();
    if (detailChanged) this.rebuildRobots();
    if (propsChanged && this.furniture) this.swapFurniture();
    this.rebuildPost();
    this.resize();
  }

  /** Robot geometry depends on the detail level: build them again from the models. */
  private rebuildRobots(): void {
    const old = this.rigs;
    const oldKit = this.kit;
    for (const rig of old.values()) {
      rig.root.removeFromParent();
      rig.dispose();
    }
    old.clear();
    oldKit.dispose();
    this.kit = new PersonKit(this.preset.detail, this.assets);
    for (const model of this.models.values()) this.addRig(model);
    this.setSelected(this.selected, false);
  }

  private rebuildPost(): void {
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    const { ao, bloom, msaa } = this.preset;
    if (!ao && !bloom) return;
    const pixelRatio = this.renderer.getPixelRatio();
    const target = new WebGLRenderTarget(
      this.width * pixelRatio,
      this.height * pixelRatio,
      { type: HalfFloatType, samples: msaa ? 4 : 0 },
    );
    const composer = new EffectComposer(this.renderer, target);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(this.width, this.height);
    composer.addPass(new RenderPass(this.scene, this.rig.camera));
    if (ao) {
      const gtao = new GTAOPass(
        this.scene,
        this.rig.camera,
        this.width,
        this.height,
      );
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.updateGtaoMaterial({
        radius: 0.9,
        distanceExponent: 1.5,
        thickness: 1.2,
        scale: 1,
        samples: 12,
      });
      composer.addPass(gtao);
    }
    this.bloom = null;
    if (bloom) {
      this.bloom = new UnrealBloomPass(
        new Vector2(this.width, this.height),
        0.42,
        0.55,
        1,
      );
      composer.addPass(this.bloom);
      this.bloom.threshold = this.theme === "dark" ? 1.15 : 1.6;
    }
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  // ---- loop ---------------------------------------------------------------

  private resize(): void {
    const { clientWidth, clientHeight } = this.opts.container;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.width = clientWidth;
    this.height = clientHeight;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.composer?.setSize(clientWidth, clientHeight);
    this.rig.resize(clientWidth, clientHeight);
    // The first real size frames the whole office; later ones only keep the limits.
    this.rig.setLayout(this.layout, !this.framed);
    this.framed = true;
  }

  private readonly frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const started = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;

    this.rig.update(dt);
    this.motion.step(dt, this.time);
    this.ambient.update(this.time, this.reduced || !this.preset.ambient);
    for (const rig of [...this.rigs.values()]) rig.update(dt, this.time);
    for (const hook of this.hooks) hook(dt, this.time);
    this.updateRings();
    this.updateLabels();
    if (this.pointerDirty) this.updateHover();

    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.rig.camera);

    this.cpuTotal += performance.now() - started;
    this.measure(dt);
  };

  private measure(dt: number): void {
    this.fpsFrames += 1;
    this.fpsClock += dt;
    if (this.fpsClock < 0.5) return;
    const fps = this.fpsFrames / this.fpsClock;
    const info = this.renderer.info.render;
    this.opts.onStats?.({
      fps,
      calls: info.calls,
      triangles: info.triangles,
      cpuMs: this.cpuTotal / this.fpsFrames,
    });
    this.cpuTotal = 0;
    this.fpsFrames = 0;
    this.fpsClock = 0;
    if (!this.autoAdapt || this.time < WARMUP_S || this.level === "low") return;
    this.lowSamples = fps < LOW_FPS ? this.lowSamples + 1 : 0;
    if (this.lowSamples >= ADAPT_SAMPLES) {
      this.lowSamples = 0;
      this.level = lower(this.level);
      this.applyPreset();
      this.opts.onAdapt?.(this.level);
    }
  }

  private updateRings(): void {
    const pulse = this.reduced ? 1 : 1 + Math.sin(this.time * 3) * 0.015;
    const place = (ring: Mesh, id: string | null) => {
      const rig = id ? this.rigs.get(id) : undefined;
      ring.visible = Boolean(rig);
      if (!rig) return;
      ring.position.set(
        rig.root.position.x,
        0.04,
        rig.root.position.z + 1.2 * rig.deskFactor,
      );
    };
    place(this.selRing, this.selected);
    this.selRing.scale.set(2.5 * pulse, 3.0 * pulse, 1);
    const sel = this.selected ? this.rigs.get(this.selected) : undefined;
    if (sel)
      this.palette.ring.color
        .setHex(sel.model.appearance.color)
        .multiplyScalar(1.6);
    place(this.hoverRing, this.hovered !== this.selected ? this.hovered : null);
  }

  // ---- labels -------------------------------------------------------------

  private addLabel(model: RobotModel): void {
    const el = document.createElement("div");
    el.className =
      "pointer-events-none absolute left-0 top-0 flex max-w-44 items-center gap-1.5 rounded-md border border-line bg-surface/90 px-2 py-1 text-xs text-ink shadow-sm backdrop-blur-sm data-[selected=true]:border-accent data-[selected=true]:ring-1 data-[selected=true]:ring-accent";
    el.style.willChange = "transform";
    el.dataset.selected = "false";
    const dot = document.createElement("span");
    dot.className = "size-2 shrink-0 rounded-full";
    const text = document.createElement("span");
    text.className = "flex min-w-0 flex-col leading-tight";
    const name = document.createElement("span");
    name.className = "truncate font-medium";
    const state = document.createElement("span");
    state.className = "truncate text-[0.65rem] text-muted";
    text.append(name, state);
    el.append(dot, text);
    const glyph = document.createElement("img");
    glyph.alt = "";
    glyph.draggable = false;
    glyph.className =
      "pointer-events-none absolute left-0 top-0 size-9 drop-shadow-md";
    glyph.style.willChange = "transform";
    this.opts.labels.append(el, glyph);
    this.labels.set(model.id, { el, name, state, dot, glyph });
    this.syncLabel(model);
  }

  private syncLabel(model: RobotModel): void {
    const label = this.labels.get(model.id);
    if (!label) return;
    label.name.textContent = model.name;
    label.state.textContent = model.appearance.label;
    label.dot.style.background = `#${model.appearance.color.toString(16).padStart(6, "0")}`;
    label.el.title = `${model.name}: ${model.appearance.label}`;
    label.glyph.src = glyphPlateUrl(model.appearance);
    // The sleeping glyph gives way to the animated "Zzz" (spec 035).
    const asleep = model.appearance.key === "asleep";
    label.glyph.hidden = asleep;
    this.zzz.set(model.id, asleep);
  }

  private removeLabel(id: string): void {
    const label = this.labels.get(id);
    label?.el.remove();
    label?.glyph.remove();
    this.zzz.remove(id);
    this.labels.delete(id);
  }

  private updateLabels(): void {
    const camera = this.rig.camera;
    // Name plates and glyphs shrink with the zoom so a crowded office stays readable.
    this.tmp.set(0, 0, 0).project(camera);
    const x0 = this.tmp.x * 0.5 * this.width;
    this.tmp.set(DESK_PITCH_X, 0, 0).project(camera);
    const pitchPx = Math.abs(this.tmp.x * 0.5 * this.width - x0);
    const plateScale = Math.min(1, Math.max(0.6, pitchPx / 150));
    const glyphScale = Math.min(1, Math.max(0.55, pitchPx / 110));
    const place = (
      el: HTMLElement,
      x: number,
      y: number,
      z: number,
      scale: number,
    ) => {
      this.tmp.set(x, y, z).project(camera);
      const visible =
        this.tmp.z < 1 &&
        Math.abs(this.tmp.x) < 1.2 &&
        Math.abs(this.tmp.y) < 1.2;
      const px = Math.round((this.tmp.x * 0.5 + 0.5) * this.width);
      const py = Math.round((-this.tmp.y * 0.5 + 0.5) * this.height);
      const css = visible
        ? `translate(${px}px, ${py}px) translate(-50%, -50%) scale(${scale.toFixed(2)})`
        : "translate(-9999px, -9999px)";
      if (el.style.transform !== css) el.style.transform = css;
    };
    for (const [id, label] of this.labels) {
      const rig = this.rigs.get(id);
      if (!rig) continue;
      // The name plate hangs at the front of the desk; the glyph floats over the head.
      label.state.hidden = plateScale < 0.8;
      place(
        label.el,
        rig.root.position.x,
        0.3,
        rig.root.position.z + 1 + 1.25 * rig.deskFactor,
        plateScale,
      );
      rig.headWorld(this.head);
      place(
        label.glyph,
        this.head.x,
        this.head.y +
          (this.reduced
            ? 0
            : Math.sin(this.time * 2 + rig.root.position.x) * 0.05),
        this.head.z,
        glyphScale,
      );
    }
    this.motion.placeBubbles(camera, this.width, this.height, plateScale);
    this.zzz.update(this.rigs, camera, this.width, this.height, glyphScale);
  }

  // ---- pointer ------------------------------------------------------------

  private bindPointer(): void {
    const el = this.opts.container;
    const toNdc = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      this.pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      toNdc(e);
      this.pointerDirty = true;
    };
    const leave = () => {
      this.pointer.set(-2, -2);
      this.pointerDirty = true;
    };
    const up = (e: PointerEvent) => {
      if (e.button !== 0 || this.rig.wasDrag) return;
      toNdc(e);
      this.opts.onSelect(this.pick());
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerup", up);
    this.disposers.push(() => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerup", up);
    });
  }

  private pick(): string | null {
    this.ray.setFromCamera(this.pointer, this.rig.camera);
    const meshes = [...this.rigs.values()]
      .filter((r) => r.root.scale.x > 0.5)
      .map((r) => r.pickMesh);
    const hit = this.ray.intersectObjects(meshes, false)[0];
    const id = hit?.object.userData.robotId;
    return typeof id === "string" ? id : null;
  }

  private updateHover(): void {
    this.pointerDirty = false;
    this.hovered = this.pick();
    this.opts.container.style.cursor = this.hovered ? "pointer" : "grab";
  }
}
