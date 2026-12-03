import { afterEach, describe, expect, it, vi } from "vitest";
import { readStateSample, type StateSample } from "~/game/StateCollector";
import type { GameRenderer } from "~/simulator/InteractiveSimulation/GameRenderer/GameRenderer";
import { SimulationService } from "~/simulator/SimulationService/SimulationService";
import { type ToramInput, toramInputDesign } from "./Input/ToramInput";
import { toramGame } from "./ToramGame";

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

const declaration = {
	kind: "state",
	selection: ["world.commandCount", "world.inputState"],
	samplePeriodMs: 8,
} as const;

describe("模拟服务跑通托拉姆物语", () => {
	afterEach(() => vi.restoreAllMocks());

	it("启动、输入、观察、暂停、恢复、停止、重新启动", async () => {
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		const renderer = new ProbeRenderer();
		const service = new SimulationService("same-thread");
		const simulation = await service.createInstance({
			input: toramInputDesign,
			renderer: () => renderer,
			game: toramGame,
		});
		const { lifecycle, input } = simulation;
		expect(lifecycle.getState()).toBe("Stopped");

		// 启动并接入消费端
		await lifecycle.start();
		expect(lifecycle.getState()).toBe("Running");
		const consumer = await simulation.attachConsumer(declaration);
		expect(renderer.latest()?.values).toEqual([0, null]);

		// 输入经采样到达世界，再经采集器到达渲染器
		input.receive({ kind: "state", target: "p1", direction: 0.5, strength: 1 } satisfies ToramInput);
		input.receive({
			kind: "command",
			target: "p1",
			name: "useSkill",
			args: { skillId: "魔法炮" },
		} satisfies ToramInput);
		await wait(60);
		expect(renderer.latest()?.values).toEqual([1, { target: "p1", direction: 0.5, strength: 1 }]);

		// 暂停期间写入的输入在恢复后生效
		await lifecycle.pause();
		expect(lifecycle.getState()).toBe("Paused");
		input.receive({ kind: "command", target: "p1", name: "dodge" } satisfies ToramInput);
		await wait(40);
		expect(renderer.latest()?.values[0]).toBe(1);
		await lifecycle.resume();
		await wait(40);
		expect(renderer.latest()?.values[0]).toBe(2);

		// 停止卸载游戏系统；重新启动后从初始状态与逻辑时刻 0 开始，上一次运行的输入不再生效
		await lifecycle.stop();
		expect(lifecycle.getState()).toBe("Stopped");
		await consumer.close();
		await lifecycle.start();
		const restarted = await simulation.attachConsumer(declaration);
		await wait(40);
		expect(renderer.latest()).toMatchObject({ sequence: 1, time: { timeMs: 0 }, values: [0, null] });

		input.receive({ kind: "command", target: "p1", name: "guard" } satisfies ToramInput);
		await wait(40);
		const sample = renderer.latest();
		expect(sample?.values[0]).toBe(1);
		expect(sample?.time.timeMs).toBeLessThan(100);

		await restarted.close();
		await service.closeInstance(simulation.id);
		expect(service.getInstance(simulation.id)).toBeNull();
	});
});
