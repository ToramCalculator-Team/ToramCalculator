import { afterEach, describe, expect, it, vi } from "vitest";
import { readEvents } from "~/game/EventCollector";
import { readStateSample } from "~/game/StateCollector";
import { GameInputController } from "~/simulator/InteractiveSimulation/GameInputController/GameInputController";
import { GameSystemHost } from "~/simulator/InteractiveSimulation/GameSystemHost/GameSystemHost";
import { HostClock } from "~/simulator/InteractiveSimulation/GameSystemHost/HostClock/HostClock";
import { ToramGameSystem } from "./GameSystem";
import { createToramInputReader, type ToramInput, toramInputDesign } from "./Input/ToramInput";
import { toramGame } from "./ToramGame";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("托拉姆输入缓冲", () => {
	it("连续输入取最新值，命令逐条读出且各读取端互不影响", () => {
		const controller = new GameInputController(toramInputDesign);
		const first = createToramInputReader(controller.buffer);
		const second = createToramInputReader(controller.buffer);
		expect(first.read(0)).toBeNull();

		controller.receive({ kind: "state", target: "p1", direction: 0, strength: 1 } satisfies ToramInput);
		controller.receive({ kind: "state", target: "p1", direction: Math.PI, strength: 0.5 } satisfies ToramInput);
		controller.receive({
			kind: "command",
			target: "p1",
			name: "useSkill",
			args: { skillId: "魔法炮" },
		} satisfies ToramInput);
		controller.receive({ kind: "command", target: "p1", name: "dodge" } satisfies ToramInput);

		const expected = {
			state: { target: "p1", direction: Math.PI, strength: 0.5 },
			commands: [
				{ target: "p1", name: "useSkill", args: { skillId: "魔法炮" } },
				{ target: "p1", name: "dodge" },
			],
		};
		const snapshot = first.read(0);
		expect(snapshot).toMatchObject(expected);
		expect(second.read(0)).toMatchObject(expected);
		expect(first.read(0)).toMatchObject({ sequence: (snapshot as { sequence: number }).sequence, commands: [] });
	});

	it("未知的输入类型抛错", () => {
		const controller = new GameInputController(toramInputDesign);
		expect(() => controller.receive({ kind: "other" })).toThrow("未知的输入类型");
	});
});

describe("世界的可观察字段", () => {
	afterEach(() => vi.restoreAllMocks());

	it("状态对象按字段路径读到世界当前的值", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const controller = new GameInputController(toramInputDesign);
		const clock = new HostClock();
		const system = new ToramGameSystem({
			mode: "FixedStep",
			clock,
			input: createToramInputReader(controller.buffer),
		});
		system.initialize();
		clock.resume();
		expect(Object.keys(system.state)).toEqual(["world.inputState", "world.commandCount"]);
		expect(system.state["world.inputState"]).toBeNull();
		expect(system.state["world.commandCount"]).toBe(0);

		controller.receive({ kind: "state", target: "p1", direction: 1.5, strength: 1 } satisfies ToramInput);
		controller.receive({ kind: "command", target: "p1", name: "dodge" } satisfies ToramInput);
		controller.receive({ kind: "command", target: "p1", name: "guard" } satisfies ToramInput);
		await wait(60);

		expect(system.state["world.inputState"]).toEqual({ target: "p1", direction: 1.5, strength: 1 });
		expect(system.state["world.commandCount"]).toBe(2);
		system.dispose();
		clock.dispose();
	});
});

describe("输入控制器到世界", () => {
	afterEach(() => vi.restoreAllMocks());

	it("控制器写入的输入在下一次采样时到达世界", async () => {
		const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
		const controller = new GameInputController(toramInputDesign);
		const host = await GameSystemHost.create({ execution: "same-thread", game: toramGame, input: controller.buffer });
		await host.start();

		controller.receive({ kind: "state", target: "p1", direction: 1.5, strength: 1 } satisfies ToramInput);
		controller.receive({
			kind: "command",
			target: "p1",
			name: "useSkill",
			args: { skillId: "魔法炮" },
		} satisfies ToramInput);
		await wait(60);
		await host.dispose();

		const lines = log.mock.calls.filter(([text]) => String(text).startsWith("[World]"));
		expect(lines.map(([, value]) => value)).toEqual([
			{ target: "p1", direction: 1.5, strength: 1 },
			{ target: "p1", name: "useSkill", args: { skillId: "魔法炮" } },
		]);
	});
});

describe("控制器到状态采集器", () => {
	afterEach(() => vi.restoreAllMocks());

	it("消费端从输出缓冲读到输入引起的状态变化", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const controller = new GameInputController(toramInputDesign);
		const host = await GameSystemHost.create({ execution: "same-thread", game: toramGame, input: controller.buffer });
		await host.start();
		const { output } = await host.addObserver({
			kind: "state",
			selection: ["world.commandCount", "world.inputState"],
			samplePeriodMs: 8,
		});

		const initial = readStateSample(output);
		expect(initial).toMatchObject({ sequence: 1, values: [0, null] });

		controller.receive({ kind: "state", target: "p1", direction: 1.5, strength: 1 } satisfies ToramInput);
		controller.receive({ kind: "command", target: "p1", name: "dodge" } satisfies ToramInput);
		await wait(60);

		const latest = readStateSample(output, 1);
		expect(latest?.values).toEqual([1, { target: "p1", direction: 1.5, strength: 1 }]);
		expect(latest?.time.timeMs).toBeGreaterThan(0);

		// 状态没有变化：发布号不变，读不到新样本
		await wait(30);
		expect(readStateSample(output, latest?.sequence)).toBeNull();

		// 暂停后求值时刻停住
		await host.pause();
		controller.receive({ kind: "command", target: "p1", name: "guard" } satisfies ToramInput);
		await wait(40);
		expect(readStateSample(output, latest?.sequence)).toBeNull();

		await host.resume();
		await wait(40);
		expect(readStateSample(output, latest?.sequence)?.values[0]).toBe(2);
		await host.dispose();
	});

	it("选择不存在的字段时抛错", async () => {
		const controller = new GameInputController(toramInputDesign);
		const host = await GameSystemHost.create({ execution: "same-thread", game: toramGame, input: controller.buffer });
		await host.start();
		await expect(host.addObserver({ kind: "state", selection: ["world.none"], samplePeriodMs: 8 })).rejects.toThrow(
			"状态对象中没有字段",
		);
		await host.dispose();
	});
});

describe("控制器到事件采集器", () => {
	afterEach(() => vi.restoreAllMocks());

	async function startHost() {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const controller = new GameInputController(toramInputDesign);
		const host = await GameSystemHost.create({ execution: "same-thread", game: toramGame, input: controller.buffer });
		await host.start();
		const send = (name: string) => controller.receive({ kind: "command", target: "p1", name } satisfies ToramInput);
		return { host, send };
	}

	it("事件逐条按发生顺序读出，带发生时刻与同刻序号，读过的不再读到", async () => {
		const { host, send } = await startHost();
		const { output } = await host.addObserver({ kind: "event", selection: ["world.commandReceived"], capacity: 4 });
		expect(readEvents(output)).toEqual([]);

		send("dodge");
		send("dodge");
		await wait(60);
		const events = readEvents(output);
		expect(events.map((event) => event.payload)).toEqual([
			{ target: "p1", name: "dodge" },
			{ target: "p1", name: "dodge" },
		]);
		expect(events[0]?.name).toBe("world.commandReceived");
		expect(events[1]?.time).toEqual({ timeMs: events[0]?.time.timeMs, cursor: (events[0]?.time.cursor ?? 0) + 1 });
		expect(readEvents(output)).toEqual([]);

		// 读过的槽被复用：累计超过容量仍然正常
		for (const name of ["a", "b", "c"]) {
			send(name);
		}
		await wait(60);
		expect(readEvents(output).map((event) => (event.payload as { name: string }).name)).toEqual(["a", "b", "c"]);
		await host.dispose();
	});

	it("未订阅的事件名收不到事件", async () => {
		const { host, send } = await startHost();
		const { output } = await host.addObserver({ kind: "event", selection: ["world.other"], capacity: 4 });
		send("dodge");
		await wait(60);
		expect(readEvents(output)).toEqual([]);
		await host.dispose();
	});

	it("路径没有对应的反应器时创建即抛错", async () => {
		const { host } = await startHost();
		await expect(
			host.addObserver({ kind: "event", selection: ["campA.team[1].player[1].damaged"], capacity: 4 }),
		).rejects.toThrow("所有权路径没有对应的反应器: campA.team[1].player[1]");
		await expect(host.addObserver({ kind: "event", selection: ["damaged"], capacity: 4 })).rejects.toThrow(
			"事件选择需要写成",
		);
		await host.dispose();
	});

	it("容量不足时停止写出，读取方读完已有事件后得到错误", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const { host, send } = await startHost();
		const { output } = await host.addObserver({ kind: "event", selection: ["world.commandReceived"], capacity: 2 });
		for (const name of ["a", "b", "c"]) {
			send(name);
		}
		await wait(60);
		expect(error).toHaveBeenCalledWith(expect.stringContaining("事件缓冲已满"));
		expect(readEvents(output).map((event) => (event.payload as { name: string }).name)).toEqual(["a", "b"]);
		expect(() => readEvents(output)).toThrow("事件缓冲容量不足");
		await host.dispose();
	});
});
