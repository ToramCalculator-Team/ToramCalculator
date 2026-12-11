/** 状态观察声明。 */
export interface StateObserverDeclaration {
	kind: "state";
	/** 状态字段的选择，写法见 [Observer.md](./Observer.md#选择)。 */
	selection: readonly string[];
	/** 采样周期，单位毫秒；真实时间，不随倍速变化。 */
	samplePeriodMs: number;
}

/** 事件观察声明。 */
export interface EventObserverDeclaration {
	kind: "event";
	/** 事件的选择，写法见 [Observer.md](./Observer.md#选择)，如 `campA.team[1].player[1].damaged`、`**.damaged`。 */
	selection: readonly string[];
	/** 事件缓冲容量，单位事件数；创建时定死。 */
	capacity: number;
}

/** 消费端声明的观察需求。 */
export type ObserverDeclaration = StateObserverDeclaration | EventObserverDeclaration;

/** 交互式观察者：按声明读取游戏系统，写入自己的输出缓冲。 */
export interface GameObserver {
	/** 观察者创建并持续写入的输出缓冲。 */
	readonly output: SharedArrayBuffer;

	/**
	 * 停止写出并释放观察者。
	 *
	 * @returns 观察者资源释放完成的 Promise
	 */
	close(): Promise<void>;
}
