import type { TimedCommand } from "../Input/GameInput";

/** 一次逻辑推进的时刻。 */
export interface GameTime {
	timeMs: number;
	cursor: number;
}

/** 游戏系统向外发布的状态快照。 */
export interface GameState extends Record<string, unknown> {}

/** 一条事件。 */
export interface GameEvent {
	/** 发布事件的实体的所有权路径。 */
	readonly source: string;
	/** 事件名。 */
	readonly name: string;
	/** 事件负载。 */
	readonly payload: unknown;
}

/** 游戏系统构造时获得的执行环境。 */
export interface GameSystemEnvironment {
	/** 方案的初始状态。 */
	initialState?: GameState;
}

/**
 * 游戏规则系统：由驱动方推进。
 *
 * 驱动方交付带时刻的输入并给出截止时刻，游戏系统按逻辑时刻的顺序处理到截止时刻为止。
 * 输入与游戏内部产生的后续工作之间的顺序由游戏系统决定。
 *
 * 设计见 [GameSystem.md](./GameSystem.md)。
 */
export interface GameSystem {
	/**
	 * 统一状态对象：以字段路径为键的只读视图，每个逻辑时刻的工作完成后可以一致读取。
	 *
	 * 字段路径是所有权路径加字段名；键集合随实体的创建与移除变化。
	 */
	readonly state: GameState;

	/**
	 * 完成装配并进入起始时刻。
	 *
	 * 在观察者挂上之后、首次推进之前调用一次。
	 */
	initialize(): void;

	/**
	 * 交付一段输入，并处理到截止时刻为止的全部工作。
	 *
	 * 调用返回时，截止时刻及之前的工作已全部完成；释放后调用不做任何事。
	 *
	 * @param inputs 按时刻排列的输入指令；时刻晚于上一次调用的截止时刻，且不晚于这次的截止时刻
	 * @param untilMs 截止逻辑时刻，单位毫秒，逐次递增：到这一时刻为止的输入已全部给出；
	 *   省略表示输入序列已完整，处理到没有后续工作为止
	 * @throws 输入的时刻不满足上述要求时抛出错误
	 */
	advance(inputs: readonly TimedCommand[], untilMs?: number): void;

	/**
	 * 获取上一项已完成逻辑工作的时刻。
	 *
	 * @returns 上一项工作时刻；尚未推进时为起始时刻
	 */
	getLastWorkTime(): GameTime;

	/**
	 * 注册一个逻辑时刻的工作完成后的通知。
	 *
	 * 每个有工作的逻辑时刻通知一次，起始时刻在首次推进中通知。
	 * 通知在这一时刻的全部写入完成后调用，此时状态可以一致读取；
	 * 读取不改变状态，也不影响后续推进。
	 *
	 * @param listener 工作完成时调用，参数为完成后的逻辑时刻
	 * @returns 取消注册的函数
	 */
	onAdvance(listener: (time: GameTime) => void): () => void;

	/**
	 * 订阅游戏系统发布的全部事件。
	 *
	 * 事件带发布它的实体的所有权路径；运行中创建的实体发布的事件同样交给订阅者。
	 *
	 * @param listener 事件发布时同步调用
	 * @returns 取消订阅的函数
	 */
	onEvent(listener: (event: GameEvent) => void): () => void;

	/** 释放运行时资源；此后系统不再推进，也不再被读取。 */
	dispose(): void;
}

/**
 * 游戏系统的类：一个具体游戏接入模拟系统的入口。
 *
 * 构造参数是执行环境；构造完成的游戏系统尚未初始化。
 */
export type GameSystemConstructor = new (environment: GameSystemEnvironment) => GameSystem;

/** 游戏注册表：游戏标识到游戏系统的类的映射，由应用装配。 */
export type GameRegistry = Readonly<Record<string, GameSystemConstructor>>;
