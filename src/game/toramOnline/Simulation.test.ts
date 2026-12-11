import { afterEach, describe, expect, it, vi } from "vitest";
import { gameRegistry } from "~/game/gameRegistry";
import type { GameRenderer } from "~/simulator/core/GameRenderer/GameRenderer";
import { readStateSample, type StateSample } from "~/simulator/core/Observer/StateCollector";
import type { Scheme } from "~/simulator/core/Scheme/Scheme";
import type { BatchSimulationTask } from "~/simulator/SimulationService/BatchSimulation/BatchSimulation";
import { serveBatchWorker } from "~/simulator/SimulationService/BatchSimulation/BatchWorker";
import { SimulationService } from "~/simulator/SimulationService/SimulationService";
import type { ToramInput } from "./Input/ToramInput";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 测试渲染器：保存每个消费端的输出缓冲，按需读取最新样本。 */
class ProbeRenderer implements GameRenderer {
	readonly outputs: SharedArrayBuffer[] = [];

	consume(_declaration: unknown, output: SharedArrayBuffer): () => void {
		this.outputs.push(output);
		return () => {
			this.outputs.splice(this.outputs.indexOf(output), 1);
		};
	}

	latest(): StateSample | null {
		const output = this.outputs[0];
		return output === undefined ? null : readStateSample(output);
	}

	async dispose(): Promise<void> {
		this.outputs.length = 0;
	}
}

/** worker 替身：在当前线程执行 worker 入口，消息仍经真实的消息通道传递。 */
class InThreadWorker {
	onerror: ((event: ErrorEvent) => void) | null = null;

	private port: MessagePort | undefined;

	postMessage(message: { port?: MessagePort }): void {
		this.port = message.port;
		(globalThis as unknown as { onmessage: (event: { data: unknown }) => void }).onmessage({ data: message });
	}

	terminate(): void {
		this.port?.close();
	}
}

let service: SimulationService | undefined;

/** 创建模拟服务；`started` 为 false 时不启动 worker 池。 */
function createService(started = true): SimulationService {
	vi.stubGlobal("onmessage", null);
	vi.stubGlobal("Worker", InThreadWorker);
	serveBatchWorker(gameRegistry);
	service = new SimulationService({ games: gameRegistry, batchWorkerUrl: "batchSimulation.worker.js" });
	if (started) {
		service.start();
	}
	return service;
}

afterEach(async () => {
	await service?.dispose();
	service = undefined;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** 交互式模拟的方案：实时输入只使用游戏标识与初始状态。 */
const scheme: Scheme = { gameId: "toram", initialState: {}, commands: [] };

const declaration = {
	kind: "state",
	selection: ["world.commandCount", "world.inputState"],
	samplePeriodMs: 8,
} as const;

describe("模拟服务跑通托拉姆物语", () => {
	it("启动、输入、观察、暂停、恢复、停止、重新启动", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const renderer = new ProbeRenderer();
		const service = createService();
		const spec = { renderer: () => renderer, execution: "same-thread" } as const;
		const simulation = await service.createInteractive(spec);
		expect(service.interactive).toBe(simulation);
		await expect(service.createInteractive(spec)).rejects.toThrow("已有交互式模拟");
		const { lifecycle, input } = simulation;
		expect(lifecycle.getState()).toBe("Stopped");

		// 启动并接入消费端
		await lifecycle.start({ schemes: [scheme], input: "live" });
		expect(lifecycle.getState()).toBe("Running");
		const consumer = await simulation.attachConsumer(declaration);
		expect(renderer.latest()?.rows[0]).toEqual({ "world.commandCount": 0, "world.inputState": null });

		// 输入经采样到达世界，再经采集器到达渲染器
		input.receive({ kind: "state", target: "p1", direction: 0.5, strength: 1 } satisfies ToramInput);
		input.receive({
			kind: "command",
			target: "p1",
			name: "useSkill",
			args: { skillId: "魔法炮" },
		} satisfies ToramInput);
		await wait(60);
		expect(renderer.latest()?.rows[0]).toEqual({
			"world.commandCount": 1,
			"world.inputState": { target: "p1", direction: 0.5, strength: 1 },
		});

		// 暂停期间写入的输入在恢复后生效
		await lifecycle.pause();
		expect(lifecycle.getState()).toBe("Paused");
		input.receive({ kind: "command", target: "p1", name: "dodge" } satisfies ToramInput);
		await wait(40);
		expect(renderer.latest()?.rows[0]?.["world.commandCount"]).toBe(1);
		await lifecycle.resume();
		await wait(40);
		expect(renderer.latest()?.rows[0]?.["world.commandCount"]).toBe(2);

		// 停止卸载游戏系统；重新启动后从初始状态与逻辑时刻 0 开始，上一次运行的输入不再生效
		const recorded = await lifecycle.stop();
		expect(lifecycle.getState()).toBe("Stopped");
		await consumer.close();

		// 停止时交回输入录制；作为方案的输入指令队列提交批量模拟，得到相同的结果
		expect(recorded.map((command) => command.input)).toEqual([
			{ kind: "state", target: "p1", direction: 0.5, strength: 1 },
			{ kind: "command", target: "p1", name: "useSkill", args: { skillId: "魔法炮" } },
			{ kind: "command", target: "p1", name: "dodge" },
		]);
		const recordedScheme: Scheme = { ...scheme, commands: recorded };
		const replayed = await service.submitBatch({
			scheme: recordedScheme,
			termination: { maxTimeMs: 10_000 },
			recording: ["world.commandCount", "world.inputState"],
		});
		expect(replayed.series.map((series) => series.points.at(-1)?.value)).toEqual([
			2,
			{ target: "p1", direction: 0.5, strength: 1 },
		]);

		// 同一份录制在交互式模拟中回放：按宿主时钟推进，输入控制器的输入不进入游戏系统
		await lifecycle.start({ schemes: [recordedScheme], input: "replay" });
		const replaying = await simulation.attachConsumer(declaration);
		expect(renderer.latest()?.rows[0]).toEqual({ "world.commandCount": 0, "world.inputState": null });
		input.receive({ kind: "command", target: "p1", name: "guard" } satisfies ToramInput);
		await wait((recorded.at(-1)?.timeMs ?? 0) + 60);
		expect(renderer.latest()?.rows[0]).toEqual({
			"world.commandCount": 2,
			"world.inputState": { target: "p1", direction: 0.5, strength: 1 },
		});
		expect(await lifecycle.stop()).toEqual(recorded);
		await replaying.close();

		await lifecycle.start({ schemes: [scheme], input: "live" });
		const restarted = await simulation.attachConsumer(declaration);
		await wait(40);
		expect(renderer.latest()).toMatchObject({
			sequence: 1,
			times: [{ timeMs: 0 }],
			rows: [{ "world.commandCount": 0, "world.inputState": null }],
		});

		input.receive({ kind: "command", target: "p1", name: "guard" } satisfies ToramInput);
		await wait(40);
		const sample = renderer.latest();
		expect(sample?.rows[0]?.["world.commandCount"]).toBe(1);
		expect(sample?.times[0]?.timeMs).toBeLessThan(100);

		await restarted.close();
		await service.closeInteractive();
		expect(service.interactive).toBeNull();
	});
});

describe("批量模拟跑通托拉姆物语", () => {
	const state = { kind: "state", target: "p1", direction: 0.5, strength: 1 } satisfies ToramInput;
	const skill = { kind: "command", target: "p1", name: "useSkill", args: { skillId: "魔法炮" } } satisfies ToramInput;
	const dodge = { kind: "command", target: "p1", name: "dodge" } satisfies ToramInput;
	const task: BatchSimulationTask = {
		scheme: {
			gameId: "toram",
			initialState: {},
			commands: [
				{ timeMs: 0, input: state },
				{ timeMs: 20, input: skill },
				{ timeMs: 40, input: dodge },
			],
		},
		termination: { maxTimeMs: 100 },
		recording: ["world.commandCount", "world.inputState"],
	};

	it("按指令队列连续推进，返回变化点序列", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const service = createService();
		const record = await service.submitBatch(task);

		// 每条指令在它的时刻生效
		expect(record.series).toEqual([
			{
				field: "world.commandCount",
				points: [
					{ timeMs: 0, value: 0 },
					{ timeMs: 20, value: 1 },
					{ timeMs: 40, value: 2 },
				],
			},
			{ field: "world.inputState", points: [{ timeMs: 0, value: { target: "p1", direction: 0.5, strength: 1 } }] },
		]);
		// 最后一条指令处理完即没有后续工作
		expect(record.termination).toEqual({ reason: "workExhausted", timeMs: 40 });

		// 同一方案重复运行得到相同记录
		expect(await service.submitBatch(task)).toEqual(record);
	});

	it("注册表中没有方案的游戏标识或选择的写法有误时失败；没有匹配的字段时没有序列", async () => {
		const service = createService();
		await expect(service.submitBatch({ ...task, scheme: { ...task.scheme, gameId: "other" } })).rejects.toThrow(
			"游戏注册表中没有: other",
		);
		await expect(service.submitBatch({ ...task, recording: ["world..none"] })).rejects.toThrow("选择的写法有误");
		expect((await service.submitBatch({ ...task, recording: ["world.none"] })).series).toEqual([]);

		// 失败的任务不影响后续任务
		expect((await service.submitBatch(task)).termination).toEqual({ reason: "workExhausted", timeMs: 40 });
	});

	it("服务启动之前提交批量实验时失败", async () => {
		const service = createService(false);
		await expect(service.submitBatch(task)).rejects.toThrow("尚未启动");
	});
});
