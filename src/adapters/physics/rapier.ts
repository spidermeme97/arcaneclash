// Adattatore fisico (Rapier, WASM). Il resto del gioco vede solo `Body` (interfaccia strutturale)
// e i metodi di PhysicsAdapter: cambiare motore = riscrivere questo file.
import RAPIER from '@dimforge/rapier3d-compat';

export interface V3 {
  x: number;
  y: number;
  z: number;
}
export interface Q4 extends V3 {
  w: number;
}

/** Sottoinsieme dell'API di un corpo rigido usato dal gioco. */
export interface Body {
  translation(): V3;
  rotation(): Q4;
  linvel(): V3;
  angvel(): V3;
  mass(): number;
  applyImpulse(v: V3, wake: boolean): void;
  applyTorqueImpulse(v: V3, wake: boolean): void;
  addForce(v: V3, wake: boolean): void;
  resetForces(wake: boolean): void;
  setLinvel(v: V3, wake: boolean): void;
  setAngvel(v: V3, wake: boolean): void;
  setTranslation(v: V3, wake: boolean): void;
  setRotation(q: Q4, wake: boolean): void;
  setNextKinematicTranslation(v: V3): void;
  setGravityScale(s: number, wake: boolean): void;
  isSleeping(): boolean;
  isDynamic(): boolean;
  isFixed(): boolean;
  sleep(): void;
  wakeUp(): void;
  userData?: unknown;
}

export type Shape =
  | { kind: 'box'; half: [number, number, number] }
  | { kind: 'sphere'; radius: number }
  | { kind: 'capsule'; halfHeight: number; radius: number }
  | { kind: 'cylinder'; halfHeight: number; radius: number }
  | { kind: 'trimesh'; vertices: Float32Array; indices: Uint32Array };

export interface BodyDesc {
  type: 'dynamic' | 'fixed' | 'kinematic';
  shape: Shape;
  position: V3;
  rotation?: Q4;
  density?: number;
  friction?: number;
  restitution?: number;
  sleeping?: boolean;
  ccd?: boolean;
  linearDamping?: number;
  angularDamping?: number;
  userData?: unknown;
}

export interface RayHit {
  body: Body | null;
  point: V3;
  normal: V3;
  distance: number;
}

export interface CharacterMoveResult {
  dx: number;
  dy: number;
  dz: number;
  grounded: boolean;
}

export interface Character {
  body: Body;
  move(desired: V3): CharacterMoveResult;
  dispose(): void;
}

export class PhysicsAdapter {
  private world!: RAPIER.World;
  private colliderOf = new Map<number, RAPIER.Collider>();
  private activeBuf: RAPIER.RigidBody[] = [];
  readonly gravity = { x: 0, y: -9.81, z: 0 };

  private constructor() {}

  static async create(): Promise<PhysicsAdapter> {
    await RAPIER.init();
    const p = new PhysicsAdapter();
    p.reset();
    return p;
  }

  /** Ricrea il mondo fisico da zero (cambio mappa/modalità): niente stato residuo. */
  reset(): void {
    this.world?.free();
    this.world = new RAPIER.World(this.gravity);
    this.world.timestep = 1 / 60;
    this.colliderOf.clear();
  }

  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
  }

  createBody(d: BodyDesc): Body {
    const rb =
      d.type === 'dynamic'
        ? RAPIER.RigidBodyDesc.dynamic()
        : d.type === 'kinematic'
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.fixed();
    rb.setTranslation(d.position.x, d.position.y, d.position.z);
    if (d.rotation) rb.setRotation(d.rotation);
    if (d.ccd) rb.setCcdEnabled(true);
    if (d.linearDamping !== undefined) rb.setLinearDamping(d.linearDamping);
    if (d.angularDamping !== undefined) rb.setAngularDamping(d.angularDamping);
    if (d.sleeping) rb.setSleeping(true);
    rb.setCanSleep(true);
    const body = this.world.createRigidBody(rb);
    body.userData = d.userData;

    const cd = this.colliderDesc(d.shape);
    cd.setDensity(d.density ?? 1);
    cd.setFriction(d.friction ?? 0.7);
    cd.setRestitution(d.restitution ?? 0.05);
    const col = this.world.createCollider(cd, body);
    this.colliderOf.set(body.handle, col);
    return body as unknown as Body;
  }

  private colliderDesc(s: Shape): RAPIER.ColliderDesc {
    switch (s.kind) {
      case 'box':
        return RAPIER.ColliderDesc.cuboid(s.half[0], s.half[1], s.half[2]);
      case 'sphere':
        return RAPIER.ColliderDesc.ball(s.radius);
      case 'capsule':
        return RAPIER.ColliderDesc.capsule(s.halfHeight, s.radius);
      case 'cylinder':
        return RAPIER.ColliderDesc.cylinder(s.halfHeight, s.radius);
      case 'trimesh':
        return RAPIER.ColliderDesc.trimesh(s.vertices, s.indices);
    }
  }

  removeBody(b: Body): void {
    const rb = b as unknown as RAPIER.RigidBody;
    this.colliderOf.delete(rb.handle);
    this.world.removeRigidBody(rb);
  }

  setType(b: Body, type: 'dynamic' | 'fixed' | 'kinematic'): void {
    const t =
      type === 'dynamic'
        ? RAPIER.RigidBodyType.Dynamic
        : type === 'fixed'
          ? RAPIER.RigidBodyType.Fixed
          : RAPIER.RigidBodyType.KinematicPositionBased;
    (b as unknown as RAPIER.RigidBody).setBodyType(t, true);
  }

  /**
   * Chiama `fn` per ogni corpo il cui collider interseca la sfera.
   * Importante: i corpi vengono raccolti PRIMA di chiamare `fn`. Modificare un corpo dentro una callback
   * di Rapier (mentre il mondo è "preso in prestito" da Rust) lascia il mondo bloccato per sempre.
   */
  queryBall(center: V3, radius: number, fn: (b: Body) => void): void {
    const shape = new RAPIER.Ball(radius);
    const found: RAPIER.RigidBody[] = [];
    const seen = new Set<number>();
    this.world.intersectionsWithShape(center, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
      const parent = col.parent();
      if (parent && !seen.has(parent.handle)) {
        seen.add(parent.handle);
        found.push(parent);
      }
      return true;
    });
    for (const b of found) fn(b as unknown as Body);
  }

  raycast(origin: V3, dir: V3, maxDist: number, exclude?: Body | null): RayHit | null {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxDist,
      true,
      undefined,
      undefined,
      undefined,
      (exclude ?? undefined) as unknown as RAPIER.RigidBody | undefined,
    );
    if (!hit) return null;
    const t = hit.timeOfImpact;
    return {
      body: (hit.collider.parent() as unknown as Body) ?? null,
      point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      distance: t,
    };
  }

  /** Corpi svegli. Raccolti prima di chiamare `fn` (vedi queryBall). */
  forEachActive(fn: (b: Body) => void): void {
    const list = this.activeBuf;
    list.length = 0;
    this.world.forEachActiveRigidBody((b) => void list.push(b));
    for (const b of list) fn(b as unknown as Body);
    list.length = 0;
  }

  createCharacter(position: V3, radius: number, halfHeight: number): Character {
    const body = this.createBody({
      type: 'kinematic',
      shape: { kind: 'capsule', halfHeight, radius },
      position,
      userData: { kind: 'player' },
    });
    const rb = body as unknown as RAPIER.RigidBody;
    const collider = this.colliderOf.get(rb.handle)!;
    const ctrl = this.world.createCharacterController(0.02);
    ctrl.enableAutostep(0.45, 0.2, false);
    ctrl.enableSnapToGround(0.4);
    ctrl.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    ctrl.setApplyImpulsesToDynamicBodies(true);
    const world = this.world;
    return {
      body,
      move: (desired) => {
        ctrl.computeColliderMovement(collider, desired);
        const m = ctrl.computedMovement();
        const p = rb.translation();
        rb.setNextKinematicTranslation({ x: p.x + m.x, y: p.y + m.y, z: p.z + m.z });
        return { dx: m.x, dy: m.y, dz: m.z, grounded: ctrl.computedGrounded() };
      },
      dispose: () => {
        world.removeCharacterController(ctrl);
        // anche la capsula: altrimenti resta un "fantasma" invisibile che blocca mira e raggi
        // (solo se il mondo fisico è ancora lo stesso: dopo reset() il corpo non esiste più)
        if (this.world === world && this.colliderOf.get(rb.handle) === collider) this.removeBody(body);
      },
    };
  }

  get bodyCount(): number {
    return this.world.bodies.len();
  }
}
