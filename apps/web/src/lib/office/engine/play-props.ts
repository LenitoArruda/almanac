import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import type { OfficeLayout } from "../layout";
import {
  GAME_PERIOD,
  PINGPONG_PERIOD,
  STATIC_CLOCK,
  netFraction,
  rallyBallHeight,
  playClock,
  type Match,
} from "../play";
import { POOL_TURN, TURN, poolLean, turnSecond } from "./play-poses";
import type { PersonRig } from "./person-rig";
import type { Matches } from "../play";

/**
 * What moves in the games of the game room (spec 038): the ping-pong ball and the
 * two paddles, the foosball ball and the rods under the players' hands, the cue
 * and the white ball of the pool table, the pads of the video game. The tables
 * themselves are the static pieces of spec 036; these small things were left out
 * of them (the ball, the paddles and the white ball) so there is only one of
 * each, and they rest on the table whenever nobody is playing.
 *
 * Everything is a function of the match time (the same clock the players' poses
 * read) and of where the hands of the players are this frame: there is no
 * physics and no per-frame step, so the speed of the ball never depends on the
 * frame rate. With reduced motion the ball does not move and the props stay in
 * the hands of the players, who are in a still pose.
 */

type Table = { x: number; z: number };

const BALL_R = 0.02;
const TABLE_TOP = 0.762;
const CLOTH_POOL = 0.846;
const CLOTH_FOOS = 0.865;
/** The paddle is drawn this late after the nominal contact: the pose of the arm eases a little behind the clock. */
const HIT_LAG = 0.1;
const POOL_BALL_R = 0.026;
/** The sliding bars under the hands are stubs: the players stand 1.7 m apart, so each reaches the middle at most. */
const ROD_STUB = 0.5;
const CUE_LENGTH = 1.45;
/** How far the white ball rolls after a shot: the table is only a metre wide across the player. */
const POOL_ROLL = 0.5;
/** Where the grip is along the cue, measured from the tip. */
const CUE_GRIP = 1.05;

const up = new Vector3(0, 1, 0);

type Captured = { turn: number; at: Vector3; dir: Vector3; u0: number };

export class PlayProps {
  readonly group = new Group();
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly paddles: Group[] = [];
  private readonly pingBall: Mesh;
  private readonly foosBall: Mesh;
  private readonly poolBall: Mesh;
  private readonly cues: Group[] = [];
  private readonly pads: Mesh[] = [];
  private readonly rods: Group[] = [];
  private tables: Partial<Record<"pingpong" | "foosball" | "pool", Table>> = {};
  /** The last contact of each rally and the aimed pool shot, kept between frames. */
  private readonly hits = new Map<number, { k: number; from: Vector3 }>();
  private readonly shots = new Map<number, Captured>();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();

  constructor(
    private readonly rigs: ReadonlyMap<string, PersonRig>,
    private readonly matches: Matches,
  ) {
    const mat = (color: number, roughness = 0.6) => {
      const m = new MeshStandardMaterial({ color, roughness });
      this.materials.push(m);
      return m;
    };
    const geo = <G extends BufferGeometry>(g: G): G => {
      this.geometries.push(g);
      return g;
    };
    const part = (g: BufferGeometry, m: Material, parent: Group, y = 0) => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = false;
      mesh.position.y = y;
      parent.add(mesh);
      return mesh;
    };

    const ballMat = mat(0xfff4e0, 0.4);
    const ball = (r: number, m: Material) => {
      const mesh = new Mesh(geo(new SphereGeometry(r, 12, 8)), m);
      mesh.castShadow = false;
      this.group.add(mesh);
      return mesh;
    };
    this.pingBall = ball(BALL_R, ballMat);
    this.foosBall = ball(0.017, mat(0xf4f1ea, 0.4));
    this.poolBall = ball(POOL_BALL_R, mat(0xf4f1ea, 0.3));

    // A paddle: a red disc facing forward on a short wooden handle.
    const disc = geo(new CylinderGeometry(0.075, 0.075, 0.012, 16));
    disc.rotateX(Math.PI / 2);
    const handle = geo(new BoxGeometry(0.025, 0.1, 0.012));
    const red = mat(0xc94a3a);
    const wood = mat(0xc89a6a);
    for (let i = 0; i < 2; i += 1) {
      const paddle = new Group();
      part(disc, red, paddle, 0.1);
      part(handle, wood, paddle, 0.01);
      this.group.add(paddle);
      this.paddles.push(paddle);
    }

    // A cue: a long tapered stick, its tip at the origin and the butt along +y.
    const cueGeo = geo(
      new CylinderGeometry(0.016, 0.006, CUE_LENGTH, 8).translate(
        0,
        CUE_LENGTH / 2,
        0,
      ),
    );
    const cueMat = mat(0xd8b27a, 0.5);
    for (let i = 0; i < 2; i += 1) {
      const cue = new Group();
      part(cueGeo, cueMat, cue);
      cue.visible = false;
      this.group.add(cue);
      this.cues.push(cue);
    }

    // A pad of the video game: a dark slab held in both hands.
    const padGeo = geo(new BoxGeometry(0.17, 0.035, 0.08));
    const padMat = mat(0x20242d, 0.5);
    for (let i = 0; i < 2; i += 1) {
      const pad = new Mesh(padGeo, padMat);
      pad.castShadow = false;
      pad.visible = false;
      this.group.add(pad);
      this.pads.push(pad);
    }

    // The foosball rods under the hands (two per player): a bar along z with a black grip at its end.
    const rodGeo = geo(new CylinderGeometry(0.012, 0.012, ROD_STUB, 8));
    rodGeo.rotateX(Math.PI / 2);
    const gripGeo = geo(new CylinderGeometry(0.03, 0.03, 0.1, 10));
    gripGeo.rotateX(Math.PI / 2);
    const metal = mat(0x9aa3ad, 0.35);
    const grip = mat(0x1b1f27);
    for (let i = 0; i < 4; i += 1) {
      const rod = new Group();
      part(rodGeo, metal, rod);
      const end = new Mesh(gripGeo, grip);
      end.position.z = -ROD_STUB / 2;
      end.castShadow = false;
      rod.add(end);
      rod.visible = false;
      this.group.add(rod);
      this.rods.push(rod);
    }
  }

  /** The tables of the new layout: the small things go back to rest on them. */
  setLayout(layout: OfficeLayout): void {
    const find = (kind: string): Table | undefined => {
      const g = layout.activities.gadgets.find((x) => x.kind === kind);
      return g ? { x: g.x, z: g.z } : undefined;
    };
    this.tables = {
      pingpong: find("pingPong"),
      foosball: find("foosball"),
      pool: find("pool"),
    };
    this.hits.clear();
    this.shots.clear();
    this.update(0, true);
  }

  update(time: number, reduced: boolean): void {
    this.rest();
    const live = new Set<number>();
    for (const match of this.matches.all()) {
      if (match.liveAt === null) continue;
      live.add(match.id);
      const t = time - match.liveAt;
      if (match.game === "pingpong") this.pingpong(match, t, reduced);
      else if (match.game === "foosball") this.foosball(match, t, reduced);
      else if (match.game === "pool") this.pool(match, t, reduced);
      else this.console(match);
    }
    for (const id of [...this.hits.keys()])
      if (!live.has(id)) this.hits.delete(id);
    for (const id of [...this.shots.keys()])
      if (!live.has(id)) this.shots.delete(id);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }

  // ---- rest ---------------------------------------------------------------------

  /** Everything where it lies when nobody plays; the games below move what they use. */
  private rest(): void {
    const { pingpong, foosball, pool } = this.tables;
    if (pingpong) {
      this.pingBall.visible = true;
      this.pingBall.position.set(
        pingpong.x - 0.15,
        TABLE_TOP + BALL_R,
        pingpong.z - 0.5,
      );
      this.paddles.forEach((p, i) => {
        const side = i === 0 ? -1 : 1;
        p.visible = true;
        p.position.set(
          pingpong.x + side * 0.45,
          TABLE_TOP + 0.008,
          pingpong.z + side * 1.25,
        );
        p.rotation.set(-Math.PI / 2, 0, 0);
        p.rotation.z = side * 0.5;
      });
    } else {
      this.pingBall.visible = false;
      for (const p of this.paddles) p.visible = false;
    }
    if (foosball) {
      this.foosBall.visible = true;
      this.foosBall.position.set(foosball.x, CLOTH_FOOS, foosball.z);
    } else this.foosBall.visible = false;
    if (pool) {
      this.poolBall.visible = true;
      this.poolBall.scale.setScalar(1);
      this.poolBall.position.set(pool.x + 0.05, CLOTH_POOL, pool.z);
    } else this.poolBall.visible = false;
    for (const cue of this.cues) cue.visible = false;
    for (const pad of this.pads) pad.visible = false;
    for (const rod of this.rods) rod.visible = false;
  }

  private rigOf(who: string | undefined): PersonRig | undefined {
    return who ? this.rigs.get(who) : undefined;
  }

  /** A hand of a player in `out`; a stand-in figure has none, so a point in front of it is used. */
  private hand(rig: PersonRig, side: "L" | "R", out: Vector3): Vector3 {
    if (rig.handWorld(side, out)) return out;
    const p = rig.root.position;
    return out.set(
      p.x + Math.sin(rig.heading) * 0.45 + (side === "L" ? 0.15 : -0.15),
      1.0,
      p.z + Math.cos(rig.heading) * 0.45,
    );
  }

  // ---- ping-pong -------------------------------------------------------------------

  private pingpong(match: Match, t: number, reduced: boolean): void {
    const table = this.tables.pingpong;
    if (!table) return;
    const half = PINGPONG_PERIOD / 2;
    const rigs = [0, 1].map((i) => this.rigOf(match.players[i]));
    // The paddles are in the hands of the players.
    rigs.forEach((rig, i) => {
      const paddle = this.paddles[i];
      if (!rig || !paddle) return;
      this.hand(rig, "R", this.a);
      paddle.position.set(this.a.x, this.a.y, this.a.z);
      paddle.rotation.set(0, rig.heading, 0);
    });
    // With reduced motion the ball lies where it rests: nothing flies.
    if (reduced) return;
    const tb = t - HIT_LAG;
    const k = Math.floor(tb / half);
    const s = tb / half - k;
    let hit = this.hits.get(match.id);
    const hitter = rigs[((k % 2) + 2) % 2];
    if (!hit || hit.k !== k) {
      hit = { k, from: hit?.from ?? new Vector3() };
      if (hitter) this.hand(hitter, "R", hit.from);
      this.hits.set(match.id, hit);
    }
    const receiver = rigs[(((k + 1) % 2) + 2) % 2];
    if (!hitter || !receiver) return;
    // From where the paddle met the ball to where the other paddle is now, with one bounce on the table in between.
    this.hand(receiver, "R", this.b);
    const x = hit.from.x + (this.b.x - hit.from.x) * s;
    const z = hit.from.z + (this.b.z - hit.from.z) * s;
    // The net is at the middle of the table: the ball clears it, bounces on the other half, then goes up to the paddle.
    const sNet = netFraction(hit.from.z, this.b.z, table.z);
    const y = rallyBallHeight(
      s,
      sNet,
      hit.from.y,
      this.b.y,
      TABLE_TOP + BALL_R,
    );
    this.pingBall.position.set(x, y, z);
  }

  // ---- foosball --------------------------------------------------------------------

  private foosball(match: Match, t: number, reduced: boolean): void {
    const table = this.tables.foosball;
    if (!table) return;
    if (!reduced) {
      const w = (2 * Math.PI) / GAME_PERIOD.foosball;
      this.foosBall.position.set(
        table.x + 0.5 * Math.sin(w * 1.1 * t),
        CLOTH_FOOS,
        table.z + 0.2 * Math.sin(w * 1.7 * t + 1),
      );
    }
    let n = 0;
    for (const who of match.players) {
      const rig = this.rigOf(who);
      if (!rig) continue;
      for (const side of ["L", "R"] as const) {
        const rod = this.rods[n++];
        if (!rod) continue;
        this.hand(rig, side, this.a);
        // The grip is in the hand; the bar runs on towards the middle of the table, and no further than it.
        const toward = table.z >= this.a.z ? 1 : -1;
        rod.visible = true;
        rod.rotation.y = toward > 0 ? 0 : Math.PI;
        rod.position.set(
          this.a.x,
          this.a.y,
          this.a.z + (toward * ROD_STUB) / 2,
        );
      }
    }
  }

  // ---- pool --------------------------------------------------------------------------

  private pool(match: Match, t: number, reduced: boolean): void {
    const table = this.tables.pool;
    if (!table) return;
    const turn = Math.floor(t / POOL_TURN);
    const shooter = turn % 2;
    for (const who of match.players) {
      const rig = this.rigOf(who);
      const role = this.matches.roleOf(who);
      const cue = this.cues[role];
      if (!rig || !cue) continue;
      const u = turnSecond(
        playClock("pool", role, reduced ? STATIC_CLOCK.pool : t),
      );
      const lean = reduced ? 0 : poolLean(u);
      this.hand(rig, "L", this.a);
      this.hand(rig, "R", this.b);
      // The cue lies between the hands while aiming and stands in the right hand otherwise.
      this.c.copy(this.b).sub(this.a);
      if (this.c.lengthSq() < 1e-4) this.c.set(0, 0, 1);
      this.c
        .normalize()
        .lerp(up, 1 - lean)
        .normalize();
      cue.visible = true;
      cue.position.copy(this.b).addScaledVector(this.c, -CUE_GRIP);
      cue.quaternion.setFromUnitVectors(up, this.c);
      if (reduced || role !== shooter) continue;
      this.shot(match.id, turn, u, cue, this.c, table);
    }
    if (reduced) return;
    const u = t - turn * POOL_TURN;
    const shot = this.shots.get(match.id);
    const shooterHere = match.players.some(
      (who) => this.matches.roleOf(who) === shooter,
    );
    if (!shooterHere) {
      // Nobody shoots this turn (practice alone): the ball lies at its place, coming back at the start of the turn.
      this.poolBall.scale.setScalar(
        turn > 0 && u < 0.5 ? Math.max(0.001, u / 0.5) : 1,
      );
      return;
    }
    if (!shot || shot.turn !== turn) {
      // The player has not placed the ball yet: it appears at the tip of the cue once it is aimed.
      this.poolBall.scale.setScalar(0.001);
      return;
    }
    const roll = u - (TURN.shotTo - 0.12);
    const d =
      roll <= 0
        ? 0
        : POOL_ROLL *
          (1 - (1 - Math.min(1, roll / 1.6)) * (1 - Math.min(1, roll / 1.6)));
    this.poolBall.position.copy(shot.at).addScaledVector(shot.dir, d);
    this.poolBall.position.x = Math.max(
      table.x - 1.0,
      Math.min(table.x + 1.0, this.poolBall.position.x),
    );
    this.poolBall.position.z = Math.max(
      table.z - 0.47,
      Math.min(table.z + 0.47, this.poolBall.position.z),
    );
    this.poolBall.position.y = CLOTH_POOL;
    const grow = Math.min(1, (u - shot.u0) / 0.4);
    const shrink =
      u > POOL_TURN - 0.6 ? Math.max(0.001, (POOL_TURN - u) / 0.6) : 1;
    this.poolBall.scale.setScalar(Math.max(0.001, Math.min(grow, shrink)));
  }

  /** Remembers where the cue points to when the player is ready, so the ball lies there and goes where the cue pushes it. */
  private shot(
    id: number,
    turn: number,
    u: number,
    cue: Group,
    dir: Vector3,
    table: Table,
  ): void {
    const have = this.shots.get(id);
    if (have && have.turn === turn) return;
    if (u < TURN.practiceFrom + 0.3 || u > TURN.practiceFrom + 1) return;
    // The ball lies just ahead of the cue tip, on the cloth (not on the rail the player leans over), and rolls the way the cue points.
    const at = cue.position.clone();
    const ahead = new Vector3(-dir.x, 0, -dir.z);
    if (ahead.lengthSq() < 1e-4) ahead.set(0, 0, 1);
    ahead.normalize();
    at.addScaledVector(ahead, 0.12);
    at.x = Math.max(table.x - 0.9, Math.min(table.x + 0.9, at.x));
    at.z = Math.max(table.z - 0.35, Math.min(table.z + 0.35, at.z));
    at.y = CLOTH_POOL;
    this.shots.set(id, { turn, at, dir: ahead, u0: u });
  }

  // ---- video game ----------------------------------------------------------------------

  private console(match: Match): void {
    match.players.forEach((who, i) => {
      const rig = this.rigOf(who);
      const pad = this.pads[this.matches.roleOf(who) || i];
      if (!rig || !pad) return;
      this.hand(rig, "L", this.a);
      this.hand(rig, "R", this.b);
      pad.visible = true;
      pad.position.copy(this.a).add(this.b).multiplyScalar(0.5);
      pad.position.y += 0.02;
      pad.rotation.set(0, rig.heading, 0);
    });
  }
}
