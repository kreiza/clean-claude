---
id: game
layer: domain
summary: Engine-native patterns, data-oriented hot paths, frame-budget allocations and fixed-timestep simulation for games
detect:
  files: ["**/project.godot", "**/*.uproject", "**/ProjectSettings/ProjectVersion.txt", "**/Cargo.toml", "**/package.json"]
  contains: ["config_version", "EngineAssociation", "m_EditorVersion", "bevy", "phaser"]
---
## Priorities

- **The engine's model first.** Write code the way the engine is built to run it, and the way the team already does:
  - Godot: scenes and nodes, signals for "something happened" upward, direct calls downward, autoloads sparingly, `Resource`s for shared data.
  - Unity: components on GameObjects, `ScriptableObject`s for data and config, prefabs, UnityEvents/C# events; DOTS/ECS only where the project uses it.
  - Unreal: Actors and ActorComponents, the Gameplay Framework (GameMode, PlayerController, Pawn), Blueprint-exposed C++ (`UPROPERTY`/`UFUNCTION`), subsystems, GAS if present.
  - ECS engines and frameworks (Bevy, Flecs, EnTT, Unity DOTS): components are plain data, systems are functions over queries, no behaviour in components.
  - Don't fight the engine with a parallel architecture (a custom entity system inside Unity, an MVC layer over Godot scenes).
- **Data-oriented where it's hot.** For anything that runs over many things each frame (particles, bullets, crowds, tiles, physics bodies), lay data out for the loop: contiguous arrays of plain values, struct-of-arrays where the loop reads few fields, hot and cold data split, batch updates in one system instead of one `Update` per object. Design for the actual counts and access patterns, measured on target hardware.
- **No allocations in per-frame hot paths.**
  - In GC runtimes (C# in Unity or Godot, JS in Phaser and web engines), per-frame garbage causes GC spikes and hitches: no `new` of reference types, LINQ, closures/lambdas capturing state, boxing, string building or concatenation, `foreach` over interfaces that allocates, or APIs that return fresh arrays, inside `Update`/`_process`/tick. Preallocate, reuse buffers, use the non-allocating API variants. Pool frequently spawned objects (engine pools such as `UnityEngine.Pool`) when profiling shows spawn or GC cost.
  - GDScript is reference-counted, not garbage-collected: no GC spikes, but creating `Array`, `Dictionary` and `String` objects every frame still costs CPU. Reuse containers in hot `_process`/`_physics_process` code, and use typed and packed arrays (`PackedVector2Array`) for bulk data.
  - In C++/Rust, no heap allocation or container growth per frame in hot loops: reserve up front, use frame/arena allocators, reuse scratch buffers.
- **Fixed-timestep simulation.** Gameplay physics and deterministic logic run in the fixed step (`_physics_process`, `FixedUpdate`, Bevy `FixedUpdate`, or an accumulator loop), with rendering interpolated between states. Cap the steps per frame so a slow frame can't spiral. Frame-rate-dependent code multiplies by the frame delta. Input sampled per frame is consumed by the fixed step without dropping presses.
- **Frame budget awareness.** Know the target (16.6 ms at 60 fps, 11.1 ms at 90 for VR) and profile with the engine's profiler before and after optimising. Spread expensive work over frames (time-slicing, coroutines, jobs) rather than doing it all in one tick.
- **Data-driven tuning.** Numbers designers tune (speeds, damage, spawn rates) live in data assets, resources, tables or exported properties, not constants buried in code.

## Relax

- **SOLID interfaces.** No `IMovable`, `IDamageable`, `IWeaponFactory` for one implementation. Engine components and signals already give composition; add an interface when two real implementations exist.
- **DI containers** (Zenject/Extenject, VContainer, custom service locators) unless the project already uses one. Engine references (exported fields, `@onready`, `GetComponent` in `Awake`, subsystems) are the wiring.
- **Deep abstraction layers** (managers of managers, repositories over save data, service layers around the physics engine). Gameplay code talks to the engine directly.
- **DRY across gameplay prototypes.** Copy and tweak while the mechanic is being found. Two enemies that share a function today will diverge next week; extract once the design settles.
- **Encapsulation purity for hot data.** Public fields or plain structs are fine where getters, properties or virtual calls cost in the inner loop.
- **Unit-test coverage targets for gameplay feel.** Test deterministic systems (damage formulas, inventory, save/load, netcode serialisation); playtests cover feel.

## LLM anti-patterns

- **Inheritance trees for entities:** `Entity` → `Character` → `Enemy` → `FlyingEnemy` → `FlyingShootingEnemy`, with behaviour in overrides. Use components or nodes composed per entity, or ECS components plus systems.
- **Lookups every frame:** `GetComponent`, `GameObject.Find`, `FindObjectOfType`, `get_node("../../Player")`, `get_tree().get_nodes_in_group()`, or `GetAllActorsOfClass` inside `Update`/`_process`/`Tick`. Cache references at setup (`Awake`/`Start`, `_ready`/`@onready`, `BeginPlay`) and invalidate on change.
- **Business-app architecture forced on gameplay code:** controllers, services, repositories and DTOs around a jump, an event bus for every call, async/await chains for animation timing.
- **Allocating in the loop:** `new Vector3[]` or `new List<>()` per frame, `string` formatting for UI every frame when the value didn't change, `Instantiate`/`Destroy` for hundreds of bullets a second in a GC runtime where the profiler shows the cost, LINQ in `Update`, a fresh `Array` or `Dictionary` built in GDScript `_process` every frame.
- **Frame-dependent logic:** movement without delta, physics forces applied in `Update` instead of `FixedUpdate`, timers counted in frames.
- **Fighting the engine:** a custom scene graph or game loop beside the engine's, manual `transform` updates on rigidbodies the physics engine owns, polling in `_process` for something a signal or event reports.
- **Every object with its own `Update`** for work that one manager or system could do in a batch over an array.
