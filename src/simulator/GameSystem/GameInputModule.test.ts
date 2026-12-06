import { afterEach, describe, expect, it } from "vitest";
import { InPort } from "~/lib/Reactor/core/port";
import { Reactor } from "~/lib/Reactor/core/reactor";
import type { Tag } from "~/lib/Reactor/core/time";
import { createInputBuffer, writeInput } from "../InteractiveSimulation/GameInputController/InputBuffer";
import { HostClock } from "../InteractiveSimulation/GameSystemHost/HostClock/HostClock";
import { ManualRealTime } from "../InteractiveSimulation/GameSystemHost/HostClock/ManualRealTime.testUtils";
import { PeriodicInputSampler } from "../InteractiveSimulation/GameSystemHost/PeriodicInputSampler";
import type { TimedCommand } from "../Scheme/Scheme";
import { GameInputReactor } from "./GameInputReactor";
import type { GameState, GameSystemEnvironment } from "./GameSystem";
import { InputReplayer } from "./InputReplayer";
import { ReactorGameSystem } from "./ReactorGameSystem";

/** 输入反应器出口上出现的一个值，连同它所在的逻辑时刻与微步。 */
interface Published {
	port: "state" | "command";
	timeMs: number;
	microstep: number;
	value: unknown;
}

/** 记录输入反应器两个出口上出现的值。 */
class Probe extends Reactor {
	readonly state = new InPort<unknown>(this);

	readonly command = new InPort<unknown>(this);

	constructor(container: Reactor, log: Published[]) {
		super(container);
		const record = (port: Published["port"], tag: Tag, value: unknown): void => {
			log.push({ port, timeMs: tag.time.toMilliseconds(), microstep: tag.microstep, value });
		};
		this.addReaction([this.state], [this.state], function (this, state) {
			record("state", this.util.getCurrentTag(), state.get());
		});
		this.addReaction([this.command], [this.command], function (this, command) {
			record("command", this.util.getCurrentTag(), command.get());
		});
	}
}

/** 只装配输入反应器与探针的游戏系统。 */
class ProbeSystem extends ReactorGameSystem {
	readonly state: GameState = {};

	readonly published: Published[] = [];

	constructor(environment: GameSystemEnvironment) {
		super(environment);
		const input = new GameInputReactor(this, environment.input);
		const probe = new Probe(this, this.published);
		this._connect(input.stateOut, probe.state);
		this._connect(input.commandOut, probe.command);
	}
}

/** 用回放器连续推进到没有后续工作，返回出口上出现的全部值。 */
function replay(commands: readonly TimedCommand[]): Promise<Published[]> {
	const system = new ProbeSystem({ mode: "Continuous", input: new InputReplayer(commands) });
	return new Promise((resolve) => {
		const finishWhenIdle = (): void => {
			if (system.getNextWorkTime() === null) {
				system.dispose();
				resolve(system.published);
			}
		};
		system.onAdvance(finishWhenIdle);
		system.initialize();
		finishWhenIdle();
	});
}

const north = { direction: 0 };
const east = { direction: 1 };
const skill = { name: "useSkill" };
const dodge = { name: "dodge" };

describe("回放器", () => {
	it("在每条指令的时刻发布：状态在第 0 个微步，命令依次占后续微步", async () => {
		const published = await replay([
			{ timeMs: 0, input: { kind: "state", ...north } },
			{ timeMs: 0, input: { kind: "command", ...skill } },
			{ timeMs: 20, input: { kind: "command", ...skill } },
			{ timeMs: 20, input: { kind: "command", ...dodge } },
			{ timeMs: 20, input: { kind: "state", ...east } },
			{ timeMs: 45, input: { kind: "state", ...north } },
		]);
		expect(published).toEqual([
			{ port: "state", timeMs: 0, microstep: 0, value: north },
			{ port: "command", timeMs: 0, microstep: 1, value: skill },
			{ port: "state", timeMs: 20, microstep: 0, value: east },
			{ port: "command", timeMs: 20, microstep: 1, value: skill },
			{ port: "command", timeMs: 20, microstep: 2, value: dodge },
			{ port: "state", timeMs: 45, microstep: 0, value: north },
		]);
	});

	it("没有输入指令时不发布任何内容", async () => {
		expect(await replay([])).toEqual([]);
	});

	it("指令的时刻不是按顺序排列的非负整数毫秒时抛错", () => {
		const build = (times: number[]) => () =>
			new InputReplayer(times.map((timeMs) => ({ timeMs, input: { kind: "command", ...skill } })));
		expect(build([20, 10])).toThrow("输入指令的时刻需要是按顺序排列的非负整数毫秒: 10");
		expect(build([-1])).toThrow("输入指令的时刻需要是按顺序排列的非负整数毫秒: -1");
		expect(build([1.5])).toThrow("输入指令的时刻需要是按顺序排列的非负整数毫秒: 1.5");
	});
});

describe("周期采集器", () => {
	let systems: ProbeSystem[] = [];
	let clock: HostClock | undefined;

	afterEach(() => {
		for (const system of systems) {
			system.dispose();
		}
		clock?.dispose();
		systems = [];
		clock = undefined;
	});

	/**
	 * 在 16ms 采样周期下写入一组输入，返回各游戏系统出口上出现的值与输入录制。
	 *
	 * 全部游戏系统共用同一个时钟与同一个周期采集器。
	 */
	function sample(systemCount = 1): { published: Published[][]; recording: TimedCommand[] } {
		const realTime = new ManualRealTime();
		const hostClock = new HostClock({ realTime });
		clock = hostClock;
		const buffer = createInputBuffer({ stateBytes: 64, commandLogBytes: 1024 });
		const recording: TimedCommand[] = [];
		const input = new PeriodicInputSampler({ buffer, samplePeriodMs: 16, recording });
		systems = Array.from(
			{ length: systemCount },
			() => new ProbeSystem({ mode: "FixedStep", clock: hostClock, input }),
		);
		for (const system of systems) {
			system.initialize();
		}
		hostClock.resume();

		// 状态之前先到的命令
		realTime.advanceTo(10);
		writeInput(buffer, { kind: "command", ...skill });
		realTime.advanceTo(20);
		writeInput(buffer, { kind: "state", ...east });
		writeInput(buffer, { kind: "state", ...north });
		realTime.advanceTo(40);
		// 只有命令
		writeInput(buffer, { kind: "command", ...skill });
		writeInput(buffer, { kind: "command", ...dodge });
		realTime.advanceTo(50);
		// 内容相同的状态被重新写入
		writeInput(buffer, { kind: "state", ...north });
		realTime.advanceTo(70);
		writeInput(buffer, { kind: "command", ...dodge });
		writeInput(buffer, { kind: "state", ...east });
		realTime.advanceTo(100);
		return { published: systems.map((system) => system.published), recording };
	}

	it("输入在写入后的下一个采样时刻发布：状态取最新值，命令逐条发布", () => {
		expect(sample().published[0]).toEqual([
			{ port: "command", timeMs: 16, microstep: 1, value: skill },
			{ port: "state", timeMs: 32, microstep: 0, value: north },
			{ port: "command", timeMs: 48, microstep: 1, value: skill },
			{ port: "command", timeMs: 48, microstep: 2, value: dodge },
			{ port: "state", timeMs: 64, microstep: 0, value: north },
			{ port: "state", timeMs: 80, microstep: 0, value: east },
			{ port: "command", timeMs: 80, microstep: 1, value: dodge },
		]);
	});

	it("输入录制记下发布的每项输入与发布时刻", () => {
		expect(sample().recording).toEqual([
			{ timeMs: 16, input: { kind: "command", ...skill } },
			{ timeMs: 32, input: { kind: "state", ...north } },
			{ timeMs: 48, input: { kind: "command", ...skill } },
			{ timeMs: 48, input: { kind: "command", ...dodge } },
			{ timeMs: 64, input: { kind: "state", ...north } },
			{ timeMs: 80, input: { kind: "state", ...east } },
			{ timeMs: 80, input: { kind: "command", ...dodge } },
		]);
	});

	it("回放器回放输入录制时，出口上出现的值、时刻与微步都相同", async () => {
		const { published, recording } = sample();
		expect(await replay(recording)).toEqual(published[0]);
	});

	it("一个采集器供多个游戏系统读取：各系统得到相同的输入，每项输入只录制一次", () => {
		const single = sample();
		const shared = sample(3);
		expect(shared.published).toEqual([single.published[0], single.published[0], single.published[0]]);
		expect(shared.recording).toEqual(single.recording);
	});
});
