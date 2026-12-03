import { afterEach, describe, expect, it } from "vitest";
import { Action } from "~/lib/Reactor/core/action";
import { Timer } from "~/lib/Reactor/core/reactor";
import { Origin, TimeValue } from "~/lib/Reactor/core/time";
import type { GameState } from "~/simulator/GameSystem/GameSystem";
import { HostClock, type RealTimeSource } from "~/simulator/InteractiveSimulation/GameSystemHost/HostClock/HostClock";
import { ReactorGameSystem, type ReactorTiming } from "./ReactorGameSystem";

/** 手动真实时间源：时间只在 `advance` 时前进，定时器与立即任务都由测试排空。 */
class ManualRealTime implements RealTimeSource {
	private now = 0;

	private nextId = 1;

	private readonly timers = new Map<number, { dueMs: number; callback: () => void }>();

	private readonly immediates = new Map<number, () => void>();

	nowMs(): number {
		return this.now;
	}

	setTimeout(delayMs: number, callback: () => void): unknown {
		const id = this.nextId++;
		this.timers.set(id, { dueMs: this.now + delayMs, callback });
		return id;
	}

	clearTimeout(handle: unknown): void {
		this.timers.delete(handle as number);
	}

	scheduleImmediate(callback: () => void): unknown {
		const id = this.nextId++;
		this.immediates.set(id, callback);
		return id;
	}

	cancelImmediate(handle: unknown): void {
		this.immediates.delete(handle as number);
	}

	/** 把真实时间推进到指定时刻，并排空到期的定时器与全部立即任务。 */
	advanceTo(timeMs: number): void {
		this.now = timeMs;
		this.flush();
	}

	/** 只触发一个到期的定时器，不排空立即任务：用于观察单次任务结束时的状态。 */
	fireOneTimerAt(timeMs: number): void {
		this.now = timeMs;
		const due = [...this.timers.entries()].find(([, timer]) => timer.dueMs <= this.now);
		if (due === undefined) {
			throw new Error("没有到期的定时器。");
		}
		this.timers.delete(due[0]);
		due[1].callback();
	}

	private flush(): void {
		for (let guard = 0; guard < 1000; guard++) {
			const immediate = this.immediates.entries().next().value;
			if (immediate !== undefined) {
				this.immediates.delete(immediate[0]);
				immediate[1]();
				continue;
			}
			const due = [...this.timers.entries()].find(([, timer]) => timer.dueMs <= this.now);
			if (due === undefined) {
				return;
			}
			this.timers.delete(due[0]);
			due[1].callback();
		}
		throw new Error("立即任务与定时器没有收敛。");
	}
}

/** 每 10ms 完成一项逻辑工作。 */
class PeriodicSystem extends ReactorGameSystem {
	readonly state: GameState = {};

	private readonly tick = new Timer(this, TimeValue.msec(10), TimeValue.msec(10));

	constructor(timing: ReactorTiming) {
		super(timing);
		this.addReaction([this.tick], [], function (this) {});
	}
}

/** 100ms 时触发并追加一个微步，500ms 时再触发一次。 */
class MicrostepSystem extends ReactorGameSystem {
	readonly state: GameState = {};

	/** 每次反应执行时的逻辑时刻与时钟时刻。 */
	readonly log: { name: string; logicalMs: number; clockMs: number }[] = [];

	private readonly first = new Timer(this, TimeValue.msec(100), 0);

	private readonly second = new Timer(this, TimeValue.msec(500), 0);

	private readonly follow = new Action<null>(this, Origin.logical);

	constructor(private readonly hostClock: HostClock) {
		super({ mode: "FixedStep", clock: hostClock });
		const record = (name: string): void => {
			this.log.push({ name, logicalMs: this.getLastWorkTime().timeMs, clockMs: this.hostClock.nowMs() });
		};
		this.addReaction([this.first], [this.schedulable(this.follow)], function (this, follow) {
			record("first");
			follow.schedule(0, null);
		});
		this.addReaction([this.follow], [], function (this) {
			record("follow");
		});
		this.addReaction([this.second], [], function (this) {
			record("second");
		});
	}
}

describe("ReactorGameSystem", () => {
	let system: ReactorGameSystem | undefined;
	const extras: ReactorGameSystem[] = [];

	afterEach(() => {
		system?.dispose();
		system = undefined;
		for (const extra of extras.splice(0)) {
			extra.dispose();
		}
	});

	it("同一时刻的微步排空后，不提前执行尚未到时刻的工作", () => {
		const realTime = new ManualRealTime();
		const clock = new HostClock({ realTime });
		const microsteps = new MicrostepSystem(clock);
		system = microsteps;
		const advances: number[] = [];
		system.onAdvance((time) => advances.push(time.timeMs));
		system.initialize();
		clock.resume();

		realTime.advanceTo(100);

		expect(microsteps.log.map((entry) => entry.name)).toEqual(["first", "follow"]);
		expect(system.getLastWorkTime().timeMs).toBe(100);
		expect(advances.at(-1)).toBe(100);

		realTime.advanceTo(500);

		expect(microsteps.log.map((entry) => entry.name)).toEqual(["first", "follow", "second"]);
		expect(microsteps.log.at(-1)).toMatchObject({ logicalMs: 500, clockMs: 500 });
	});

	it("同一时刻的全部微步在一次任务内完成", () => {
		const realTime = new ManualRealTime();
		const clock = new HostClock({ realTime });
		const microsteps = new MicrostepSystem(clock);
		system = microsteps;
		const advances: number[] = [];
		system.onAdvance((time) => advances.push(time.timeMs));
		system.initialize();
		clock.resume();

		realTime.fireOneTimerAt(100);

		expect(microsteps.log.map((entry) => entry.name)).toEqual(["first", "follow"]);
		expect(advances.filter((timeMs) => timeMs === 100)).toHaveLength(1);
	});

	it("同一线程内的系统各按自己的时钟推进，连续推进的系统可以并存", async () => {
		const realTime = new ManualRealTime();
		const shared = new HostClock({ realTime });
		const other = new HostClock({ realTime, rate: 2 });
		const first = new PeriodicSystem({ mode: "FixedStep", clock: shared });
		const second = new PeriodicSystem({ mode: "FixedStep", clock: shared });
		const doubled = new PeriodicSystem({ mode: "FixedStep", clock: other });
		const continuous = new PeriodicSystem({ mode: "Continuous" });
		extras.push(first, second, doubled, continuous);
		const reached = new Promise<void>((resolve) => {
			continuous.onAdvance((time) => {
				if (time.timeMs >= 1000) {
					continuous.dispose();
					resolve();
				}
			});
		});
		for (const each of [first, second, doubled, continuous]) {
			each.initialize();
		}
		shared.resume();
		other.resume();

		realTime.advanceTo(30);
		await reached;

		expect(first.getLastWorkTime().timeMs).toBe(30);
		expect(second.getLastWorkTime().timeMs).toBe(30);
		expect(doubled.getLastWorkTime().timeMs).toBe(60);
		expect(continuous.getLastWorkTime().timeMs).toBe(1000);

		other.pause();
		realTime.advanceTo(60);

		expect(first.getLastWorkTime().timeMs).toBe(60);
		expect(doubled.getLastWorkTime().timeMs).toBe(60);
	});

	it("连续推进不等待时间，逻辑时刻从 0 起算，释放后停止", async () => {
		const continuous = new PeriodicSystem({ mode: "Continuous" });
		system = continuous;
		const times: number[] = [];
		const finished = new Promise<void>((resolve) => {
			continuous.onAdvance((time) => {
				times.push(time.timeMs);
				if (time.timeMs >= 60_000) {
					continuous.dispose();
					resolve();
				}
			});
		});
		const startedAt = performance.now();
		continuous.initialize();
		await finished;
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(times[0]).toBe(10);
		expect(times[1]).toBe(20);
		expect(times.at(-1)).toBe(60_000);
		expect(times).toHaveLength(6000);
		expect(performance.now() - startedAt).toBeLessThan(5000);
	});
});
