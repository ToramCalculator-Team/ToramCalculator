import { describe, expect, it } from "vitest";
import type { GameState, GameSystem, GameTime } from "../GameSystem/GameSystem";
import { Recorder } from "./Recorder";
import { TerminationObserver, type TerminationResult } from "./TerminationObserver";

/** 手动推进的游戏系统：测试直接改状态并发出工作边界通知。 */
class ManualGameSystem implements GameSystem {
	readonly state: GameState = { hp: 100, sources: { base: 10 } };

	private time: GameTime = { timeMs: 0, cursor: 0 };

	private readonly listeners = new Set<(time: GameTime) => void>();

	initialize(): void {}

	getLastWorkTime(): GameTime {
		return this.time;
	}

	/** 是否还有后续工作。 */
	hasWork = true;

	getNextWorkTime(): GameTime | null {
		return this.hasWork ? { timeMs: this.time.timeMs + 10, cursor: 0 } : null;
	}

	onAdvance(listener: (time: GameTime) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	onEvent(): () => void {
		return () => undefined;
	}

	dispose(): void {}

	advance(timeMs: number, change: (state: GameState) => void = () => undefined): void {
		change(this.state);
		this.time = { timeMs, cursor: 0 };
		for (const listener of [...this.listeners]) {
			listener(this.time);
		}
	}
}

describe("记录器", () => {
	it("首个变化点是初始值，之后只在值变化的工作边界追加", () => {
		const system = new ManualGameSystem();
		const recorder = new Recorder(system, ["hp", "sources"]);
		recorder.sample();
		system.advance(10, (state) => {
			state.hp = 70;
		});
		system.advance(20);
		system.advance(30, (state) => {
			(state.sources as Record<string, number>).buff = 5;
		});
		const series = recorder.close();
		system.advance(40, (state) => {
			state.hp = 0;
		});

		expect(series).toEqual([
			{
				field: "hp",
				points: [
					{ timeMs: 0, value: 100 },
					{ timeMs: 10, value: 70 },
				],
			},
			{
				field: "sources",
				points: [
					{ timeMs: 0, value: { base: 10 } },
					{ timeMs: 30, value: { base: 10, buff: 5 } },
				],
			},
		]);
	});

	it("字段不在状态对象中时抛错", () => {
		expect(() => new Recorder(new ManualGameSystem(), ["mp"])).toThrow("状态对象中没有字段: mp");
	});
});

describe("终止观察者", () => {
	it("到达逻辑时间上限的工作边界上报一次", () => {
		const system = new ManualGameSystem();
		const observer = new TerminationObserver(system, { maxTimeMs: 25 });
		const results: TerminationResult[] = [];
		observer.onTerminate((result) => results.push(result));
		system.advance(10);
		system.advance(20);
		expect(results).toEqual([]);
		system.advance(30);
		system.advance(40);
		expect(results).toEqual([{ reason: "maxTime", timeMs: 30 }]);
		observer.dispose();
	});

	it("没有后续工作时以 workExhausted 终止", () => {
		const system = new ManualGameSystem();
		const observer = new TerminationObserver(system, { maxTimeMs: 100 });
		const results: TerminationResult[] = [];
		observer.onTerminate((result) => results.push(result));
		observer.check();
		expect(results).toEqual([]);
		system.hasWork = false;
		system.advance(10);
		expect(results).toEqual([{ reason: "workExhausted", timeMs: 10 }]);
	});
});
