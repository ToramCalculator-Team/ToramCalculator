import { afterEach, describe, expect, it, vi } from "vitest";
import type { TimedCommand } from "~/simulator/core/Input/GameInput";
import { Recorder } from "~/simulator/core/Observer/Recorder";
import { runBatchSimulation } from "~/simulator/SimulationService/BatchSimulation/BatchSimulation";
import { InputBufferSampler } from "~/simulator/SimulationService/InteractiveSimulation/GameSystemHost/InputModule/InputBufferSampler";
import { InputReplayer } from "~/simulator/SimulationService/InteractiveSimulation/GameSystemHost/InputModule/InputReplayer";
import { InputWriter } from "~/simulator/SimulationService/InteractiveSimulation/InputWriter/InputWriter";
import { ToramGameSystem } from "./GameSystem";
import type { ToramInput } from "./Input/ToramInput";

const move = { kind: "state", target: "p1", direction: 0.5, strength: 1 } satisfies ToramInput;
const release = { kind: "state", target: "p1", direction: 0.5, strength: 0 } satisfies ToramInput;
const skill = { kind: "command", target: "p1", name: "useSkill", args: { skillId: "魔法炮" } } satisfies ToramInput;
const dodge = { kind: "command", target: "p1", name: "dodge" } satisfies ToramInput;

describe("ToramGameSystem", () => {
	let system: ToramGameSystem | undefined;

	afterEach(() => {
		vi.restoreAllMocks();
		system?.dispose();
		system = undefined;
	});

	it("按截止时刻推进：输入在交付的时刻到达世界，没有新的截止时刻时停住", () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const controller = new InputWriter();
		const sampler = new InputBufferSampler(controller.buffer);
		const interactive = new ToramGameSystem({});
		system = interactive;
		interactive.initialize();

		interactive.advance(sampler.read(32), 32);
		expect(interactive.state["world.inputState"]).toBeNull();

		controller.receive(move);
		controller.receive(skill);
		controller.receive(dodge);
		expect(interactive.state["world.commandCount"]).toBe(0);
		interactive.advance(sampler.read(48), 48);
		expect(interactive.getLastWorkTime().timeMs).toBe(48);
		expect(interactive.state["world.inputState"]).toEqual({ target: "p1", direction: 0.5, strength: 1 });
		expect(interactive.state["world.commandCount"]).toBe(2);
	});

	it("一次交付完整的输入指令队列：直接处理到指令的时刻", () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const continuous = new ToramGameSystem({});
		system = continuous;
		const times: number[] = [];
		continuous.onAdvance((time) => times.push(time.timeMs));
		continuous.initialize();
		continuous.advance([{ timeMs: 10_000, input: dodge }]);

		expect(times).toEqual([0, 10_000]);
		expect(continuous.state["world.commandCount"]).toBe(1);
	});

	it("按周期推进录制的输入经批量回放与另一种周期下的回放得到相同的运行记录", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const fields = ["world.commandCount", "world.inputState"];
		const controller = new InputWriter();
		const sampler = new InputBufferSampler(controller.buffer);
		const recording: TimedCommand[] = [];
		const interactive = new ToramGameSystem({ initialState: {} });
		system = interactive;
		const recorder = new Recorder(interactive, fields);
		interactive.initialize();
		/** 各推进时刻之前写入的输入。 */
		const writes: Record<number, () => void> = {
			16: () => controller.receive(move),
			48: () => {
				controller.receive(skill);
				controller.receive(dodge);
			},
			80: () => controller.receive(release),
		};
		for (let untilMs = 0; untilMs <= 112; untilMs += 16) {
			writes[untilMs]?.();
			const inputs = sampler.read(untilMs);
			recording.push(...inputs);
			interactive.advance(inputs, untilMs);
		}
		const series = recorder.close();

		expect(recording.map((command) => command.timeMs)).toEqual([16, 48, 48, 80]);
		expect(series[0]?.points).toEqual([
			{ timeMs: 0, value: 0 },
			{ timeMs: 48, value: 2 },
		]);

		const record = await runBatchSimulation(
			{
				scheme: { gameId: "toram", initialState: {}, commands: recording },
				termination: { maxTimeMs: 112 },
				recording: fields,
			},
			{ toram: ToramGameSystem },
		);
		expect(record.series).toEqual(series);
		// 批量模拟没有推进周期：最后一条输入处理完即没有后续工作
		expect(record.termination).toEqual({ reason: "workExhausted", timeMs: 80 });

		// 同一份录制经回放器按另一种周期交付，运行记录相同
		const replayer = new InputReplayer(recording);
		const replay = new ToramGameSystem({ initialState: {} });
		const replayRecorder = new Recorder(replay, fields);
		replay.initialize();
		replay.advance(replayer.read(47), 47);
		expect(replay.getLastWorkTime().timeMs).toBe(16);
		expect(replay.state["world.commandCount"]).toBe(0);
		replay.advance(replayer.read(112), 112);
		expect(replay.getLastWorkTime().timeMs).toBe(80);
		expect(replayRecorder.close()).toEqual(series);
		replay.dispose();
	});
});
