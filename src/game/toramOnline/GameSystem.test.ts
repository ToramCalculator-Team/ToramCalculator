import { afterEach, describe, expect, it, vi } from "vitest";
import { runBatchSimulation } from "~/simulator/BatchSimulation/BatchSimulation";
import { InputReplayer } from "~/simulator/GameSystem/InputReplayer";
import { GameInputController } from "~/simulator/InteractiveSimulation/GameInputController/GameInputController";
import { HostClock } from "~/simulator/InteractiveSimulation/GameSystemHost/HostClock/HostClock";
import { ManualRealTime } from "~/simulator/InteractiveSimulation/GameSystemHost/HostClock/ManualRealTime.testUtils";
import { PeriodicInputSampler } from "~/simulator/InteractiveSimulation/GameSystemHost/PeriodicInputSampler";
import { Recorder } from "~/simulator/Observer/Recorder";
import type { TimedCommand } from "~/simulator/Scheme/Scheme";
import { ToramGameSystem } from "./GameSystem";
import type { ToramInput } from "./Input/ToramInput";

/** 交互式模拟使用的输入模块：读取控制器的输入缓冲，并把采到的输入记入录制。 */
function sampling(controller: GameInputController, recording: TimedCommand[] = []): PeriodicInputSampler {
	return new PeriodicInputSampler({ buffer: controller.buffer, samplePeriodMs: 16, recording });
}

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

	it("交互式：按时钟推进，暂停时停住，输入经周期采集器到达世界", () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const realTime = new ManualRealTime();
		const clock = new HostClock({ realTime });
		const controller = new GameInputController();
		const interactive = new ToramGameSystem({ mode: "FixedStep", clock, input: sampling(controller) });
		system = interactive;
		interactive.initialize();
		clock.resume();

		realTime.advanceTo(40);
		expect(interactive.getLastWorkTime().timeMs).toBe(32);
		expect(interactive.state["world.inputState"]).toBeNull();

		controller.receive(move);
		controller.receive(skill);
		controller.receive(dodge);
		realTime.advanceTo(50);
		expect(interactive.getLastWorkTime().timeMs).toBe(48);
		expect(interactive.state["world.inputState"]).toEqual({ target: "p1", direction: 0.5, strength: 1 });
		expect(interactive.state["world.commandCount"]).toBe(2);

		clock.pause();
		const pausedAt = interactive.getLastWorkTime().timeMs;
		realTime.advanceTo(300);
		expect(interactive.getLastWorkTime().timeMs).toBe(pausedAt);

		clock.advanceTo(interactive.getNextWorkTime()?.timeMs ?? 0);
		expect(interactive.getLastWorkTime().timeMs).toBe(pausedAt + 16);
	});

	it("连续：不接时钟，直接推进到输入指令的时刻", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const commands = [{ timeMs: 10_000, input: dodge }];
		const continuous = new ToramGameSystem({
			mode: "Continuous",
			input: new InputReplayer(commands),
		});
		system = continuous;
		const finished = new Promise<number>((resolve) => {
			continuous.onAdvance((time) => {
				continuous.dispose();
				resolve(time.timeMs);
			});
		});
		continuous.initialize();

		expect(await finished).toBe(10_000);
		expect(continuous.state["world.commandCount"]).toBe(1);
	});

	it("交互式录制的输入经批量回放与宿主时钟下的回放得到相同的运行记录", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const fields = ["world.commandCount", "world.inputState"];
		const realTime = new ManualRealTime();
		const clock = new HostClock({ realTime });
		const controller = new GameInputController();
		const recording: TimedCommand[] = [];
		const interactive = new ToramGameSystem({
			mode: "FixedStep",
			clock,
			input: sampling(controller, recording),
			initialState: {},
		});
		system = interactive;
		const recorder = new Recorder(interactive, fields);
		interactive.initialize();
		recorder.sample();
		clock.resume();

		realTime.advanceTo(10);
		controller.receive(move);
		realTime.advanceTo(40);
		controller.receive(skill);
		controller.receive(dodge);
		realTime.advanceTo(70);
		controller.receive(release);
		realTime.advanceTo(112);
		const series = recorder.close();

		// 输入在写入后的下一个采样时刻（16ms 周期）被读到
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
		// 批量模拟没有采样周期：最后一条输入处理完即没有后续工作
		expect(record.termination).toEqual({ reason: "workExhausted", timeMs: 80 });

		// 同一份录制在宿主时钟下回放：按时钟推进到每条指令的时刻，运行记录相同
		const replayRealTime = new ManualRealTime();
		const replayClock = new HostClock({ realTime: replayRealTime });
		const replay = new ToramGameSystem({
			mode: "FixedStep",
			clock: replayClock,
			input: new InputReplayer(recording),
			initialState: {},
		});
		const replayRecorder = new Recorder(replay, fields);
		replay.initialize();
		replayRecorder.sample();
		replayClock.resume();

		replayRealTime.advanceTo(47);
		expect(replay.getLastWorkTime().timeMs).toBe(16);
		expect(replay.state["world.commandCount"]).toBe(0);
		replayRealTime.advanceTo(112);
		expect(replay.getLastWorkTime().timeMs).toBe(80);
		expect(replayRecorder.close()).toEqual(series);
		replay.dispose();
		replayClock.dispose();
	});
});
