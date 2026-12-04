import type { GameSystem } from "../GameSystem/GameSystem";

/** 一个变化点。 */
export interface ChangePoint {
	/** 变化发生的逻辑时刻，单位毫秒。 */
	readonly timeMs: number;
	/** 字段在该时刻的值。 */
	readonly value: unknown;
}

/** 一个字段的记录。 */
export interface FieldSeries {
	readonly field: string;
	/** 按逻辑时刻递增的变化点序列。 */
	readonly points: readonly ChangePoint[];
}

/**
 * 记录器：在工作边界读取选定字段，记录每个字段的变化点。
 *
 * 设计见 [Recorder.md](./Recorder.md)。
 */
export class Recorder {
	private readonly series: { field: string; points: ChangePoint[]; lastText: string | undefined }[];

	private readonly unsubscribe: () => void;

	/**
	 * @param gameSystem 被记录的游戏系统
	 * @param fields 记录声明中的字段路径
	 * @throws 字段不在统一状态对象中时抛出错误
	 */
	constructor(
		private readonly gameSystem: GameSystem,
		fields: readonly string[],
	) {
		for (const field of fields) {
			if (!Object.hasOwn(gameSystem.state, field)) {
				throw new Error(`状态对象中没有字段: ${field}`);
			}
		}
		this.series = fields.map((field) => ({ field, points: [], lastText: undefined }));
		this.unsubscribe = gameSystem.onAdvance(() => this.sample());
	}

	/** 读取一次全部字段，值有变化的字段追加一个变化点。 */
	sample(): void {
		const { timeMs } = this.gameSystem.getLastWorkTime();
		for (const entry of this.series) {
			const value = this.gameSystem.state[entry.field];
			// 以文本比较并保存副本：结构化的值在之后的工作中可能被原地修改
			const text = JSON.stringify(value);
			if (text === entry.lastText) {
				continue;
			}
			entry.lastText = text;
			entry.points.push({ timeMs, value: text === undefined ? undefined : JSON.parse(text) });
		}
	}

	/**
	 * 封闭记录并返回。
	 *
	 * @returns 每个字段一条变化点序列
	 */
	close(): readonly FieldSeries[] {
		this.unsubscribe();
		return this.series.map(({ field, points }) => ({ field, points }));
	}
}
