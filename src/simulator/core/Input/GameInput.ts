/** 一项输入的负载：内容由游戏定义。 */
export type GameInputPayload = Readonly<Record<string, unknown>>;

/**
 * 一项输入：状态或命令。
 *
 * 状态取最新值，命令逐条消费。`kind` 之外的字段是负载。
 */
export type GameInput = { readonly kind: "state" | "command" } & GameInputPayload;

/** 一条输入指令：带逻辑时刻的一项输入。 */
export interface TimedCommand {
	/** 指令生效的逻辑时刻，单位毫秒。 */
	readonly timeMs: number;
	/** 一项输入：状态或命令。 */
	readonly input: GameInput;
}
