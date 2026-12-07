/** 一项输入的负载：内容由游戏定义。 */
export type GameInputPayload = Readonly<Record<string, unknown>>;

/**
 * 一项输入：状态或命令。
 *
 * 状态取最新值，命令逐条消费。`kind` 之外的字段是负载。
 */
export type GameInput = { readonly kind: "state" | "command" } & GameInputPayload;

/** 同一逻辑时刻进入游戏系统的一批输入。 */
export interface GameInputBatch {
	/** 这一时刻的状态；没有新状态时为 undefined。 */
	readonly state: GameInputPayload | undefined;
	/** 这一时刻的命令，按顺序排列。 */
	readonly commands: readonly GameInputPayload[];
}

/**
 * 输入模块：按逻辑时刻排列的输入批次序列，由执行环境提供。
 *
 * 游戏系统从第 0 批开始按序号读取：先取得一批的时刻，逻辑时间到达该时刻时读取这一批，
 * 状态先生效，命令按顺序逐条处理。同一个输入模块可以交给多个游戏系统，各自读到相同的批次。
 *
 * 设计见 [GameInputModule.md](./GameInputModule.md)。
 */
export interface GameInputModule {
	/**
	 * 取得一批输入的逻辑时刻。各批的时刻严格递增。
	 *
	 * @param index 批次序号，从 0 开始
	 * @returns 这一批的逻辑时刻，单位毫秒；没有这一批时返回 null
	 */
	timeMsOf(index: number): number | null;

	/**
	 * 读取一批输入。游戏系统在逻辑时间到达这一批的时刻时调用，并按序号逐批读取；
	 * 同一批被多个游戏系统读取时内容相同。
	 *
	 * @param index 批次序号
	 * @returns 这一批的状态与命令
	 * @throws 没有这一批，或这一批之前的批次尚未被读取时抛出错误
	 */
	read(index: number): GameInputBatch;
}
