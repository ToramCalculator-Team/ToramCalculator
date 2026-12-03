import { afterEach, describe, expect, it } from "vitest";
import { InPort } from "~/lib/Reactor/core/port";
import { Reactor } from "~/lib/Reactor/core/reactor";
import type { GameInputReader } from "~/simulator/GameSystem/GameSystem";
import { HostClock, type RealTimeSource } from "~/simulator/InteractiveSimulation/GameSystemHost/HostClock/HostClock";
import { ToramGameSystem } from "./GameSystem";

/** 手动真实时间源：时间只在 `advanceTo` 时前进。 */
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

	advanceTo(timeMs: number): void {
		while (this.now < timeMs) {
			this.now += 1;
			for (let guard = 0; guard < 1000; guard++) {
				const immediate = this.immediates.entries().next().value;
				if (immediate !== undefined) {
					this.immediates.delete(immediate[0]);
					immediate[1]();
					continue;
				}
				const due = [...this.timers.entries()].find(([, timer]) => timer.dueMs <= this.now);
				if (due === undefined) {
					break;
				}
				this.timers.delete(due[0]);
				due[1].callback();
			}
		}
	}
}

/** 记录世界输入端口上出现的值。 */
class InputProbe extends Reactor {
	readonly state = new InPort<unknown>(this);

	readonly command = new InPort<unknown>(this);

	readonly states: unknown[] = [];

	readonly commands: { value: unknown; cursor: number }[] = [];

	constructor(container: Reactor) {
		super(container);
		const probe = this;
		this.addReaction([this.state], [this.state], function (this, state) {
			probe.states.push(state.get());
		});
		this.addReaction([this.command], [this.command], function (this, command) {
			probe.commands.push({ value: command.get(), cursor: this.util.getCurrentTag().microstep });
		});
	}
}

/** 在输入采样器与世界之间多接一个探针。 */
class ProbedSystem extends ToramGameSystem {
	readonly probe = new InputProbe(this);

	constructor(...args: ConstructorParameters<typeof ToramGameSystem>) {
		super(...args);
		const { inputSampler } = this as unknown as {
			inputSampler: { stateOut: InPort<unknown>; commandOut: InPort<unknown> };
		};
		this._connect(inputSampler.stateOut, this.probe.state);
		this._connect(inputSampler.commandOut, this.probe.command);
	}
}

describe("ToramGameSystem", () => {
	let system: ToramGameSystem | undefined;

	afterEach(() => {
		system?.dispose();
		system = undefined;
	});

	it("交互式：按时钟推进，暂停时停住，输入经采样器进入网络", () => {
		const realTime = new ManualRealTime();
		const clock = new HostClock({ realTime });
		let published: unknown = null;
		const input: GameInputReader = { read: () => published };
		const probed = new ProbedSystem({ mode: "FixedStep", clock, input });
		system = probed;
		probed.initialize();
		clock.resume();

		realTime.advanceTo(40);
		expect(probed.getLastWorkTime().timeMs).toBe(32);
		expect(probed.probe.states).toEqual([]);

		published = { sequence: 1, state: { direction: "north" }, commands: ["skill-a", "skill-b"] };
		realTime.advanceTo(50);
		expect(probed.getLastWorkTime().timeMs).toBe(48);
		expect(probed.probe.states).toEqual([{ direction: "north" }]);
		expect(probed.probe.commands).toEqual([
			{ value: "skill-a", cursor: 1 },
			{ value: "skill-b", cursor: 2 },
		]);

		realTime.advanceTo(100);
		expect(probed.probe.states).toHaveLength(1);
		expect(probed.probe.commands).toHaveLength(2);

		clock.pause();
		const pausedAt = probed.getLastWorkTime().timeMs;
		realTime.advanceTo(300);
		expect(probed.getLastWorkTime().timeMs).toBe(pausedAt);

		clock.advanceTo(probed.getNextWorkTime()?.timeMs ?? 0);
		expect(probed.getLastWorkTime().timeMs).toBe(pausedAt + 16);
	});

	it("连续：不接时钟，自行推进", async () => {
		const continuous = new ToramGameSystem({ mode: "Continuous", input: { read: () => null } });
		system = continuous;
		const finished = new Promise<number>((resolve) => {
			continuous.onAdvance((time) => {
				if (time.timeMs >= 10_000) {
					continuous.dispose();
					resolve(time.timeMs);
				}
			});
		});
		continuous.initialize();

		expect(await finished).toBe(10_000);
	});

	it("输入快照形状不符时抛错", () => {
		const realTime = new ManualRealTime();
		const clock = new HostClock({ realTime });
		system = new ToramGameSystem({ mode: "FixedStep", clock, input: { read: () => ({ sequence: 1 }) } });

		expect(() => system?.initialize()).toThrow("输入快照形状不符");
	});
});
