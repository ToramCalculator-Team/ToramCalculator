import type { GameSystem } from "../GameSystem/GameSystem";

/** 一项终止条件。 */
export type TerminationCondition =
	/** 事件发生时终止；选择的写法是所有权路径加事件名。 */
	| { readonly kind: "event"; readonly selection: string }
	/** 字段的值与阈值的比较成立时终止；字段是统一状态对象的字段路径。 */
	| {
			readonly kind: "threshold";
			readonly field: string;
			readonly comparison: "<" | "<=" | ">" | ">=" | "==";
			readonly value: number;
	  };

/** 终止条件。 */
export interface TerminationConditions {
	/** 逻辑时间上限，单位毫秒。 */
	readonly maxTimeMs: number;
	/** 任意一项成立即终止。 */
	readonly conditions?: readonly TerminationCondition[];
}

/** 终止判断结果。 */
export interface TerminationResult {
	/** 终止原因：条件成立、到达时间上限或游戏系统没有后续工作。 */
	readonly reason: "condition" | "maxTime" | "workExhausted";
	/** 成立的条件；原因是 `condition` 时给出。 */
	readonly condition?: TerminationCondition;
	/** 终止时的逻辑时刻，单位毫秒。 */
	readonly timeMs: number;
}

type ThresholdCondition = Extract<TerminationCondition, { kind: "threshold" }>;

const comparisons: Record<ThresholdCondition["comparison"], (left: number, right: number) => boolean> = {
	"<": (left, right) => left < right,
	"<=": (left, right) => left <= right,
	">": (left, right) => left > right,
	">=": (left, right) => left >= right,
	"==": (left, right) => left === right,
};

/**
 * 终止观察者：在工作边界按终止条件判断一次运行是否结束。
 *
 * 设计见 [TerminationObserver.md](./TerminationObserver.md)。
 */
export class TerminationObserver {
	private readonly listeners = new Set<(result: TerminationResult) => void>();

	private readonly cancels: (() => void)[] = [];

	private readonly thresholds: ThresholdCondition[] = [];

	/** 本项逻辑工作中已发生的事件条件，在工作边界上报。 */
	private occurred: TerminationCondition | undefined;

	private terminated = false;

	/**
	 * @param gameSystem 被判断的游戏系统
	 * @param conditions 终止条件
	 * @throws 条件引用的字段或事件所在的实体不存在时抛出错误
	 */
	constructor(
		private readonly gameSystem: GameSystem,
		private readonly conditions: TerminationConditions,
	) {
		try {
			for (const condition of conditions.conditions ?? []) {
				if (condition.kind === "threshold") {
					if (!Object.hasOwn(gameSystem.state, condition.field)) {
						throw new Error(`状态对象中没有字段: ${condition.field}`);
					}
					this.thresholds.push(condition);
				} else {
					this.cancels.push(
						gameSystem.onEvent(condition.selection, () => {
							this.occurred ??= condition;
						}),
					);
				}
			}
		} catch (error) {
			this.dispose();
			throw error;
		}
		this.cancels.push(gameSystem.onAdvance(() => this.check()));
	}

	/** 按当前状态判断一次；任务在 `initialize` 之后调用一次，此后的判断由工作边界通知驱动。 */
	check(): void {
		if (this.terminated) {
			return;
		}
		const { timeMs } = this.gameSystem.getLastWorkTime();
		const condition = this.occurred ?? this.thresholds.find((threshold) => this.holds(threshold));
		let result: TerminationResult;
		if (condition !== undefined) {
			result = { reason: "condition", condition, timeMs };
		} else if (timeMs >= this.conditions.maxTimeMs) {
			result = { reason: "maxTime", timeMs };
		} else if (this.gameSystem.getNextWorkTime() === null) {
			result = { reason: "workExhausted", timeMs };
		} else {
			return;
		}
		this.terminated = true;
		for (const listener of [...this.listeners]) {
			listener(result);
		}
	}

	/**
	 * 登记终止通知。
	 *
	 * @param listener 条件成立时调用
	 * @returns 取消登记的函数
	 */
	onTerminate(listener: (result: TerminationResult) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** 取消订阅并释放。 */
	dispose(): void {
		for (const cancel of this.cancels.splice(0)) {
			cancel();
		}
		this.listeners.clear();
	}

	private holds(threshold: ThresholdCondition): boolean {
		const value = this.gameSystem.state[threshold.field];
		return typeof value === "number" && comparisons[threshold.comparison](value, threshold.value);
	}
}
