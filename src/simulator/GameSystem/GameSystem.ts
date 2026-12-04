import type { TimeValue } from "~/lib/Reactor/core/time";

/** 一次逻辑推进的时刻。 */
export interface GameTime {
	timeMs: number;
	cursor: number;
}

/** 游戏系统向外发布的状态快照。 */
export interface GameState extends Record<string, unknown> {}

/**
 * 一项输入：状态或命令。
 *
 * 状态取最新值，命令逐条消费。`kind` 之外的字段是负载，内容由游戏定义。
 */
export type GameInput = { readonly kind: "state" | "command" } & Readonly<Record<string, unknown>>;

/** 输入读取端一次读到的快照。 */
export interface GameInputSnapshot {
	/** 发布号；与上次相同表示没有新输入。 */
	readonly sequence: number;
	/** 最新一项状态输入的负载；尚未有过状态输入时为 null。 */
	readonly state: unknown;
	/** 上次读取之后的命令负载，按发布顺序排列。 */
	readonly commands: readonly unknown[];
}

/** 游戏系统读取输入的最小接口。 */
export interface GameInputReader {
	/**
	 * 读取当前可用的游戏输入。
	 *
	 * @param timeMs 读取时的逻辑时刻；脚本读取端据此给出到期的指令
	 * @returns 当前输入快照或没有输入时的 null
	 */
	read(timeMs: number): GameInputSnapshot | null;
}

/**
 * 游戏系统可见的时钟能力。
 *
 * 读当前时刻与安排、取消唤醒；启停由模拟系统掌握，不经过这个类型。
 */
export interface ClockPort {
	/** 当前逻辑时刻。 */
	now(): TimeValue;

	/** 当前逻辑时刻，单位毫秒。 */
	nowMs(): number;

	/**
	 * 安排一次唤醒。
	 *
	 * 回调由时钟推进时触发，不得在调用内同步执行。
	 *
	 * @param delayMs 相对当前时刻的延迟，单位毫秒
	 * @param callback 到期时调用
	 * @returns 可取消的句柄
	 */
	setTimeout(delayMs: number, callback: () => void): number;

	/**
	 * 取消已安排的唤醒。
	 *
	 * @param handle 唤醒句柄
	 */
	clearTimeout(handle: number): void;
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
	 * 完成装配并开始接受调度。
	 *
	 * 在观察者挂上之后、开始推进之前调用一次；此后状态只随调度推进。
	 */
	initialize(): void;

	/**
	 * 获取上一项已完成逻辑工作的时刻。
	 *
	 * @returns 上一项工作时刻；尚未推进时为起始时刻
	 */
	getLastWorkTime(): GameTime;

	/**
	 * 获取下一项逻辑工作的时刻。
	 *
	 * 状态采集器用它给出当前状态参数的有效上界。
	 *
	 * @returns 下一项工作时刻；没有已排定工作时返回 null
	 */
	getNextWorkTime(): GameTime | null;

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

	/**
	 * 订阅一个事件。
	 *
	 * @param selection 所有权路径加事件名，如 `campA.team[1].player[1].damaged`
	 * @param listener 事件发布时同步调用，参数为事件负载
	 * @returns 取消订阅的函数
	 * @throws 路径没有对应的实体时抛出错误
	 */
	onEvent(selection: string, listener: (payload: unknown) => void): () => void;

	/** 释放运行时资源；此后系统不再被唤醒，也不再被读取。 */
	dispose(): void;
}
