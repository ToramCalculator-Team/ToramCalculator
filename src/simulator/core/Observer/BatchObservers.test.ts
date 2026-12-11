import { describe, expect, it } from "vitest";
import type { GameEvent, GameState, GameSystem, GameTime } from "../GameSystem/GameSystem";
import { ObservableState } from "../GameSystem/ObservableState";
import { Recorder } from "./Recorder";
import { TerminationObserver, type TerminationResult } from "./TerminationObserver";

/** 手动推进的游戏系统：测试直接改状态、增删字段、发布事件并发出工作边界通知。 */
class ManualGameSystem implements GameSystem {
	/** 字段的值；测试直接修改。 */
	readonly values: Record<string, unknown> = { hp: 100, sources: { base: 10 } };

	private readonly observables = new ObservableState();

	readonly state: GameState = this.observables.view;

	private readonly undefines = new Map<string, () => void>();

	private readonly eventListeners = new Set<(event: GameEvent) => void>();

	private time: GameTime = { timeMs: 0, cursor: 0 };

	private readonly listeners = new Set<(time: GameTime) => void>();

	constructor() {
		for (const field of Object.keys(this.values)) {
			this.add(field, this.values[field]);
		}
	}

	initialize(): void {}

	/** 登记一个字段，对应一个实体的创建。 */
	add(field: string, value: unknown): void {
		this.values[field] = value;
		this.undefines.set(
			field,
			this.observables.define(field, () => this.values[field]),
		);
	}

	/** 注销一个字段，对应一个实体的移除。 */
	remove(field: string): void {
		this.undefines.get(field)?.();
	}

	/** 发布一条事件。 */
	emit(event: GameEvent): void {
		for (const listener of [...this.eventListeners]) {
			listener(event);
		}
	}

	getLastWorkTime(): GameTime {
		return this.time;
	}

	onAdvance(listener: (time: GameTime) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	onEvent(listener: (event: GameEvent) => void): () => void {
		this.eventListeners.add(listener);
		return () => {
			this.eventListeners.delete(listener);
		};
	}

	dispose(): void {}

	advance(): void {}

	/** 完成一个逻辑时刻的工作：改状态并发出工作边界通知。 */
	work(timeMs: number, change: (values: Record<string, unknown>) => void = () => undefined): void {
		change(this.values);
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
		system.work(10, (values) => {
			values.hp = 70;
		});
		system.work(20);
		system.work(30, (values) => {
			(values.sources as Record<string, number>).buff = 5;
		});
		const series = recorder.close();
		system.work(40, (values) => {
			values.hp = 0;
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

	it("运行中创建的实体从出现起记录，移除时记下结束时刻", () => {
		const system = new ManualGameSystem();
		const recorder = new Recorder(system, ["campA.*.hp"]);
		recorder.sample();
		system.add("campA.player[1].hp", 50);
		system.work(10);
		system.add("campA.summon[2].hp", 20);
		system.work(20, (values) => {
			values["campA.player[1].hp"] = 40;
		});
		system.remove("campA.summon[2].hp");
		system.work(30);

		expect(recorder.close()).toEqual([
			{
				field: "campA.player[1].hp",
				points: [
					{ timeMs: 10, value: 50 },
					{ timeMs: 20, value: 40 },
				],
			},
			{ field: "campA.summon[2].hp", points: [{ timeMs: 20, value: 20 }], endTimeMs: 30 },
		]);
	});

	it("没有匹配的字段时没有序列；选择的写法有误时抛错", () => {
		expect(new Recorder(new ManualGameSystem(), ["mp"]).close()).toEqual([]);
		expect(() => new Recorder(new ManualGameSystem(), ["a..b"])).toThrow('选择的写法有误: "a..b"');
	});
});

describe("终止观察者", () => {
	it("到达逻辑时间上限的工作边界上报一次", () => {
		const system = new ManualGameSystem();
		const observer = new TerminationObserver(system, { maxTimeMs: 25 });
		const results: TerminationResult[] = [];
		observer.onTerminate((result) => results.push(result));
		system.work(10);
		system.work(20);
		expect(results).toEqual([]);
		system.work(30);
		system.work(40);
		expect(results).toEqual([{ reason: "maxTime", timeMs: 30 }]);
		observer.dispose();
	});

	it("事件条件按选择匹配运行中创建的实体发布的事件，在工作边界上报", () => {
		const system = new ManualGameSystem();
		const condition = { kind: "event", selection: "campB.**.died" } as const;
		const observer = new TerminationObserver(system, { maxTimeMs: 100, conditions: [condition] });
		const results: TerminationResult[] = [];
		observer.onTerminate((result) => results.push(result));
		system.emit({ source: "campA.player[1]", name: "died", payload: null });
		system.work(10);
		expect(results).toEqual([]);
		system.emit({ source: "campB.team[1].mob[3]", name: "died", payload: null });
		expect(results).toEqual([]);
		system.work(20);
		expect(results).toEqual([{ reason: "condition", condition, timeMs: 20 }]);
		observer.dispose();
	});

	it("阈值条件的字段出现后参与比较", () => {
		const system = new ManualGameSystem();
		const condition = { kind: "threshold", field: "campB.alive", comparison: "<=", value: 0 } as const;
		const observer = new TerminationObserver(system, { maxTimeMs: 100, conditions: [condition] });
		const results: TerminationResult[] = [];
		observer.onTerminate((result) => results.push(result));
		system.work(10);
		system.add("campB.alive", 1);
		system.work(20);
		expect(results).toEqual([]);
		system.work(30, (values) => {
			values["campB.alive"] = 0;
		});
		expect(results).toEqual([{ reason: "condition", condition, timeMs: 30 }]);
		observer.dispose();
	});
});
