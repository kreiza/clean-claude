---
id: systems-embedded
layer: domain
summary: Bounded memory, ISR discipline, predictable timing, hardware access through the HAL and failure handling for firmware and bare-metal systems
detect:
  files: ["**/platformio.ini", "**/CMakeLists.txt", "**/*.cmake", "**/Cargo.toml"]
  contains: ["[env:", "arm-none-eabi", "zephyr", "cortex-m", "embassy", "idf_path"]
  paths: ["**/prj.conf", "**/sdkconfig", "**/sdkconfig.defaults", "**/main/idf_component.yml"]
---
## Priorities

- **Static or bounded memory.** Know the worst case at build time.
  - Buffers, queues, pools and task stacks are statically sized or allocated once at init (the Power of Ten rule: no dynamic allocation after initialisation). Where the project follows MISRA C (Rule 21.3, Required, bans the `<stdlib.h>` allocation functions; MISRA C:2025 is the current edition) or CERT C (MEM rules), check the project's documented deviations before treating a use as a violation. Fixed-capacity containers (`heapless`, ETL, RTOS memory slabs and pools) replace growable ones.
  - Check the map file and stack usage (`-fstack-usage`, `cargo size`/`cargo bloat`, RTOS stack watermarks) when adding a buffer, recursion or a large local.
  - Bounded loops: every loop that waits on hardware has a timeout or iteration limit.
- **No heap, no blocking in ISRs or hot paths.** An interrupt handler does the minimum: read or clear the hardware, push to a lock-free queue, ring buffer or flag, signal a task, return. No `malloc`/`new`, no `printf`, no blocking kernel calls (sleep, waiting on a mutex, a queue send with timeout) in ISR context; use the RTOS's ISR-safe variants (`...FromISR`, `k_*` calls documented as ISR-safe, `K_NO_WAIT`). Defer the rest to a thread, work queue or the main loop.
- **Predictable timing.** Know the deadline and the worst-case path for each periodic task and interrupt. Prefer polling-free designs (DMA, interrupts, timers) to busy-waiting; keep critical sections and interrupt-disabled regions short and measured. Don't add floating point, division or library calls to a tight loop on a core without an FPU or divider without checking the cost.
- **Explicit ownership and lifetimes.** Each peripheral, DMA buffer and shared variable has one owner. Data shared between an ISR and the main context is accessed atomically or inside a critical section (atomics where the core supports them, `Mutex<RefCell<_>>`/critical-section in Rust, RTOS primitives). A DMA buffer is not touched by the CPU while a transfer is in flight, and its memory region and cache maintenance are correct for the part.
- **Hardware access through the HAL and the vendor's register definitions.** Use the project's HAL/PAC/driver layer (CMSIS, vendor HAL/LL, Zephyr device API, `embedded-hal` traits, a PAC). `volatile` is for memory-mapped registers and variables changed by ISRs or hardware, not a synchronisation primitive: it gives no atomicity and no ordering with other memory. Read-modify-write on shared registers is protected.
- **Failure modes are designed.** A watchdog is fed from the main loop or a supervisor that checks every critical task is alive, never from a timer interrupt. Brown-out, reset cause and fault handlers (HardFault, panic handler) record what happened before resetting. Every driver call's error return is checked; a failed sensor gives a defined degraded state, not stale data treated as fresh.
- **Build configuration is part of the code.** Kconfig/`prj.conf`, ESP-IDF `sdkconfig.defaults`, `platformio.ini` environments, linker scripts, Cargo features and target triples change behaviour. Review them as code; keep board-specific values in board files, not `#ifdef` forests in application logic.

## Relax

- **Abstraction for testability that costs cycles or RAM.** No virtual interface over every GPIO pin or vtable per driver on a part with 32 KB of flash. Test logic by separating pure computation from register access, using host builds, link-time substitution or static (template/generic) dispatch, and on-target tests for drivers.
- **Exceptions, RTTI and the full standard library where the toolchain disables them** (`-fno-exceptions -fno-rtti`, `#![no_std]`). Use error codes, `Result`, `std::expected`/ETL equivalents, and static polymorphism.
- **DRY when it hides timing.** Two copies of a tight loop, each visibly bounded, beat a shared helper with a callback whose cost and blocking behaviour can't be seen at the call site. Inline the critical path.
- **Clean-code layering** (services, repositories, DI containers). Firmware layers are hardware → drivers → application, defined by the project.
- **Small functions as a goal.** A state machine in one `switch` that fits the timing analysis is better than ten indirections.

## LLM anti-patterns

- **`malloc`/`new`/`Box::new`/`Vec::push` in loops** or per message, on a system with no heap budget, fragmenting the heap until it fails after days.
- **Blocking delays in interrupts:** `HAL_Delay`, `delay_ms`, `k_sleep`, `vTaskDelay`, busy-wait loops or `printf` inside an ISR or a callback that runs in interrupt context (HAL `...Callback` functions often do).
- **Desktop-library assumptions:** `std::vector`, `std::string`, `std::map`, `iostream` or exceptions on bare metal; `std::thread`, filesystem or sockets where none exist; `println!` or `std::` in a `#![no_std]` crate instead of the project's logger (`defmt`, RTT, a UART log backend).
- **Missing `volatile` or atomic access** for ISR-shared flags, so the optimiser hoists the read out of the loop; or the opposite, `volatile` used as if it made a counter increment atomic.
- **Writing registers by magic address** (`*(uint32_t*)0x40021018 |= 4`) when the HAL or PAC names them.
- **Feeding the watchdog from a timer ISR**, which keeps resetting it while the main loop is hung.
- **Unbounded waits on hardware:** `while (!(UART->SR & TXE));` with no timeout.
- **Ignoring return codes** from HAL and driver calls, or `unwrap()`/`expect()` in firmware paths where a panic resets the device in the field.
