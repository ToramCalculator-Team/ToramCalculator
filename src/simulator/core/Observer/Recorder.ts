import type { GameSystem } from "../GameSystem/GameSystem";
import { createStateSelector } from "./Selection";

/** 一个变化点。 */
export interface ChangePoint {
	/** 变化发生的逻辑时刻，单位毫秒。 */
	readonly timeMs: number;
	/** 字段在该时刻的值。 */
	readonly value: unknown;
}

/** 一个字段的记录。 */
export interface FieldSeries {
	/** 字段路径。 */
	readonly field: string;
	/** 按逻辑时刻递增的变化点序列。 */
	readonly points: readonly ChangePoint[];
	/** 字段所属实体被移除的逻辑时刻，单位毫秒；字段保留到运行结束时没有。 */
	readonly endTimeMs?: number;
}

interface SeriesEntry {
	points: ChangePoint[];
	lastText: string | undefined;
	endTimeMs?: number;
}

/**
 * 记录器：在工作边界读取选择匹配到的字段，记录每个字段的变化点。
 *
 * 设计见 [Recorder.md](./Recorder.md)。
 */
export class Recorder {
	/** 出现过的字段的记录，按首次出现的顺序排列。 */
	private readonly series = new Map<string, SeriesEntry>();

	private readonly select: ReturnType<typeof createStateSelector>;

	/** 上一次采样时匹配到的字段路径。 */
	private lastPaths: readonly string[] = [];

	private readonly unsubscribe: () => void;

	/**
	 * @param gameSystem 被记录的游戏系统
	 * @param fields 记录声明：状态字段的选择，写法见 [Observer.md](./Observer.md#选择)
	 * @throws 选择的写法有误时抛出错误
	 */
	constructor(
		private readonly gameSystem: GameSystem,
		fields: readonly string[],
	) {
		this.select = createStateSelector(fields);
		this.unsubscribe = gameSystem.onAdvance(() => this.sample());
	}

	/** 读取一次当前匹配到的全部字段，值有变化的字段追加一个变化点。 */
	sample(): void {
		const { timeMs } = this.gameSystem.getLastWorkTime();
		const paths = this.select(this.gameSystem.state);
		// 不再匹配到的字段在这个工作边界结束
		const current = new Set(paths);
		for (const field of this.lastPaths) {
			const entry = this.series.get(field);
			if (entry !== undefined && !current.has(field)) {
				entry.endTimeMs = timeMs;
			}
		}
		this.lastPaths = paths;
		for (const field of paths) {
			let entry = this.series.get(field);
			if (entry === undefined) {
				entry = { points: [], lastText: undefined };
				this.series.set(field, entry);
			}
			const value = this.gameSystem.state[field];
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
	 * @returns 每个出现过的字段一条变化点序列，按首次出现的顺序排列
	 */
	close(): readonly FieldSeries[] {
		this.unsubscribe();
		return [...this.series].map(([field, { points, endTimeMs }]) =>
			endTimeMs === undefined ? { field, points } : { field, points, endTimeMs },
		);
	}
}
