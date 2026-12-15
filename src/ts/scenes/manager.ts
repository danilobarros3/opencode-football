// Scene registry with typed enter() arguments. Scenes switch by id, so scene modules never import
// each other (no circular imports).
import type { TeamKey } from '../sprites.js';

export interface SceneArgs {
  intro: undefined;
  title: { readonly fromIntro: boolean };
  select: undefined;
  football: TeamKey;
}
export type SceneId = keyof SceneArgs;

export interface Scene<K extends SceneId> {
  enter(arg: SceneArgs[K]): void;
  update(dt: number): void;
  draw(g: CanvasRenderingContext2D): void;
  onBlur?(): void;
}

type Registry = { [K in SceneId]: Scene<K> };
type ChangeHook = (id: SceneId) => void;

let registry: Registry | null = null;
let currentId: SceneId = 'intro';
const hooks: ChangeHook[] = [];

export const Scenes = {
  register(r: Registry): void { registry = r; },
  onChange(h: ChangeHook): void { hooks.push(h); },
  get id(): SceneId { return currentId; },
  current(): Scene<SceneId> {
    if (!registry) throw new Error('scenes not registered');
    return registry[currentId] as Scene<SceneId>;
  },
  go<K extends SceneId>(id: K, arg: SceneArgs[K]): void {
    if (!registry) throw new Error('scenes not registered');
    currentId = id;
    for (const h of hooks) h(id);
    const scene: Scene<K> = registry[id];
    scene.enter(arg);
  },
};
