import type { ClockPort } from "../HostClock/HostClock";

/** 一次逻辑推进的时刻。 */
export interface GameTime {
	timeMs: number;
	cursor: number;
}

/** 游戏系统向外发布的状态快照。 */
export interface GameState extends Record<string, unknown> {}

/** 游戏系统读取输入的最小接口。 */
export interface GameInputReader {
	/**
	 * 读取当前可用的游戏输入。
	 *
	 * @returns 当前输入快照或没有输入时的 null
	 */
	read(): unknown | null;
}

/** 推进方式。 */
export type TimeAdvanceMode = "FixedStep" | "Continuous";

/**
 * 游戏系统构造时获得的执行环境。
 *
 * 推进方式在构造时确定：交互式模拟由宿主时钟唤醒，批量模拟连续推进，不使用时钟。
 */
export type GameSystemEnvironment =
	| {
			/** 每个逻辑时刻由宿主时钟唤醒。 */
			mode: "FixedStep";
			/** 宿主时钟：唯一的逻辑时间来源与唤醒来源。 */
			clock: ClockPort;
			input: GameInputReader;
			initialState?: GameState;
	  }
	| {
			/** 每项逻辑工作完成后立即安排下一项。 */
			mode: "Continuous";
			input: GameInputReader;
			initialState?: GameState;
	  };

/** 在宿主时钟提供的环境中运行的游戏规则系统。 */
export interface GameSystem {
	/** 统一状态对象，每步逻辑工作完成后更新。 */
	readonly state: GameState;

	/**
	 * 获取当前已完成的逻辑时刻。
	 *
	 * @returns 当前逻辑时刻
	 */
	getCurrentTime(): GameTime;

	/**
	 * 获取下一项逻辑工作的时刻。
	 *
	 * @returns 下一项工作时刻；没有已排定工作时返回 null
	 */
	getNextTime(): GameTime | null;

	/**
	 * 注册一项逻辑工作完成后的通知。
	 *
	 * 通知在这次工作的全部写入完成后调用，此时状态可以一致读取；
	 * 读取不改变状态，也不影响后续推进。
	 *
	 * @param listener 工作完成时调用，参数为完成后的逻辑时刻
	 * @returns 取消注册的函数
	 */
	onAdvance(listener: (time: GameTime) => void): () => void;

	/** 释放运行时资源；此后系统不再被唤醒，也不再被读取。 */
	dispose(): void;
}
