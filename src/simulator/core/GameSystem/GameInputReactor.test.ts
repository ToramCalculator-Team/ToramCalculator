import { describe, expect, it } from "vitest";
import { InPort } from "~/lib/Reactor/core/port";
import { Reactor } from "~/lib/Reactor/core/reactor";
import type { Tag } from "~/lib/Reactor/core/time";
import { InputBufferSampler } from "~/simulator/SimulationService/InteractiveSimulation/GameSystemHost/InputModule/InputBufferSampler";
import { InputReplayer } from "~/simulator/SimulationService/InteractiveSimulation/GameSystemHost/InputModule/InputReplayer";
import {
	createInputBuffer,
	writeInput,
} from "~/simulator/SimulationService/InteractiveSimulation/InputBuffer/InputBuffer";
import type { TimedCommand } from "../Input/GameInput";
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
	readonly published: Published[] = [];

	constructor() {
		super();
		const probe = new Probe(this, this.published);
		this._connect(this.input.stateOut, probe.state);
		this._connect(this.input.commandOut, probe.command);
	}
}

/** 一次交付完整的输入指令队列，返回出口上出现的全部值。 */
function run(commands: readonly TimedCommand[]): Published[] {
	const system = new ProbeSystem();
	system.initialize();
	system.advance(commands);
	system.dispose();
	return system.published;
}

const north = { direction: 0 };
const east = { direction: 1 };
const skill = { name: "useSkill" };
const dodge = { name: "dodge" };

describe("输入反应器", () => {
	it("在每条指令的时刻发布：同一时刻的状态取最后一项并先发布，命令依次占后续微步", () => {
		const published = run([
			{ timeMs: 0, input: { kind: "state", ...north } },
			{ timeMs: 0, input: { kind: "command", ...skill } },
			{ timeMs: 20, input: { kind: "command", ...skill } },
			{ timeMs: 20, input: { kind: "command", ...dodge } },
			{ timeMs: 20, input: { kind: "state", ...east } },
			{ timeMs: 45, input: { kind: "state", ...north } },
		]);
		expect(published).toEqual([
			// 起始时刻的第 0 个微步属于启动，输入从下一个微步开始
			{ port: "state", timeMs: 0, microstep: 1, value: north },
			{ port: "command", timeMs: 0, microstep: 2, value: skill },
			{ port: "state", timeMs: 20, microstep: 0, value: east },
			{ port: "command", timeMs: 20, microstep: 1, value: skill },
			{ port: "command", timeMs: 20, microstep: 2, value: dodge },
			{ port: "state", timeMs: 45, microstep: 0, value: north },
		]);
	});

	it("没有输入指令时不发布任何内容", () => {
		expect(run([])).toEqual([]);
	});

	it("指令的时刻不是按顺序排列的非负整数毫秒，或输入类型未知时抛错", () => {
		const at = (times: number[]) => () =>
			run(times.map((timeMs) => ({ timeMs, input: { kind: "command", ...skill } })));
		expect(at([20, 10])).toThrow("输入指令的时刻需要是按顺序排列的非负整数毫秒: 10");
		expect(at([-1])).toThrow("输入指令的时刻需要是按顺序排列的非负整数毫秒: -1");
		expect(at([1.5])).toThrow("输入指令的时刻需要是按顺序排列的非负整数毫秒: 1.5");
		expect(() => run([{ timeMs: 0, input: { kind: "other" } as never }])).toThrow("未知的输入类型: other");
	});

	it("早于当前逻辑时刻的指令被拒绝", () => {
		const system = new ProbeSystem();
		system.initialize();
		system.advance([{ timeMs: 30, input: { kind: "command", ...skill } }], 30);
		expect(() => system.advance([{ timeMs: 20, input: { kind: "command", ...dodge } }], 40)).toThrow(
			"输入指令的时刻早于当前逻辑时刻: 20 < 30",
		);
		system.dispose();
	});
});

describe("实时驱动下的输入模块", () => {
	/**
	 * 以 16ms 为周期推进若干游戏系统，期间按时刻写入一组输入。
	 *
	 * @returns 各游戏系统出口上出现的值与输入录制
	 */
	function drive(systemCount = 1): { published: Published[][]; recording: TimedCommand[] } {
		const buffer = createInputBuffer({ stateBytes: 64, commandLogBytes: 1024 });
		const sampler = new InputBufferSampler(buffer);
		const systems = Array.from({ length: systemCount }, () => new ProbeSystem());
		const recording: TimedCommand[] = [];
		/** 各逻辑时刻（不含）之前写入的输入。 */
		const writes: Record<number, () => void> = {
			16: () => writeInput(buffer, { kind: "command", ...skill }),
			32: () => {
				writeInput(buffer, { kind: "state", ...east });
				writeInput(buffer, { kind: "state", ...north });
			},
			48: () => {
				writeInput(buffer, { kind: "command", ...skill });
				writeInput(buffer, { kind: "command", ...dodge });
			},
			// 内容相同的状态被重新写入
			64: () => writeInput(buffer, { kind: "state", ...north }),
			80: () => {
				writeInput(buffer, { kind: "command", ...dodge });
				writeInput(buffer, { kind: "state", ...east });
			},
		};
		for (const system of systems) {
			system.initialize();
		}
		for (let untilMs = 0; untilMs <= 96; untilMs += 16) {
			writes[untilMs]?.();
			const inputs = sampler.read(untilMs);
			recording.push(...inputs);
			for (const system of systems) {
				system.advance(inputs, untilMs);
			}
		}
		for (const system of systems) {
			system.dispose();
		}
		return { published: systems.map((system) => system.published), recording };
	}

	it("缓冲采集器：输入在写入后的下一次读取中给出，时刻是读取的截止时刻", () => {
		const { published, recording } = drive();
		expect(recording).toEqual([
			{ timeMs: 16, input: { kind: "command", ...skill } },
			{ timeMs: 32, input: { kind: "state", ...north } },
			{ timeMs: 48, input: { kind: "command", ...skill } },
			{ timeMs: 48, input: { kind: "command", ...dodge } },
			{ timeMs: 64, input: { kind: "state", ...north } },
			{ timeMs: 80, input: { kind: "state", ...east } },
			{ timeMs: 80, input: { kind: "command", ...dodge } },
		]);
		expect(published[0]).toEqual([
			{ port: "command", timeMs: 16, microstep: 1, value: skill },
			{ port: "state", timeMs: 32, microstep: 0, value: north },
			{ port: "command", timeMs: 48, microstep: 1, value: skill },
			{ port: "command", timeMs: 48, microstep: 2, value: dodge },
			{ port: "state", timeMs: 64, microstep: 0, value: north },
			{ port: "state", timeMs: 80, microstep: 0, value: east },
			{ port: "command", timeMs: 80, microstep: 1, value: dodge },
		]);
	});

	it("一次读取供多个游戏系统使用：各系统得到相同的输入", () => {
		const single = drive();
		const shared = drive(3);
		expect(shared.published).toEqual([single.published[0], single.published[0], single.published[0]]);
		expect(shared.recording).toEqual(single.recording);
	});

	it("录制的输入一次交付，或经回放器按周期交付，出口上的值、时刻与微步都相同", () => {
		const { published, recording } = drive();
		expect(run(recording)).toEqual(published[0]);

		const replayer = new InputReplayer(recording);
		const system = new ProbeSystem();
		system.initialize();
		// 推进周期与录制时不同
		for (let untilMs = 0; untilMs <= 100; untilMs += 25) {
			system.advance(replayer.read(untilMs), untilMs);
		}
		system.dispose();
		expect(system.published).toEqual(published[0]);
	});
});
