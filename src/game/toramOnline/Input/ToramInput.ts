// 输入负载用类型别名声明：别名可以赋给带索引签名的 `GameInput`，接口不行。

/**
 * 方向控制器的连续输入：取最新值。
 *
 * 每份输入都带目标实体；切换控制对象只需要改写 `target`。
 */
export type ToramInputState = {
	/** 接受输入的实体 ID。 */
	// TODO: 改用所有权路径（如 `campA.team[1].player[1]`），与状态字段路径、事件订阅使用同一套寻址
	readonly target: string;
	/** 移动方向：世界水平面上的角度，单位弧度。 */
	readonly direction: number;
	/** 移动强度，范围 0 到 1；0 表示松开方向控制器。 */
	readonly strength: number;
};

/** 离散命令：逐条消费，是否接受由目标实体的状态机决定。 */
export type ToramInputCommand = {
	/** 接受命令的实体 ID。 */
	readonly target: string;
	/** 命令名，例如 `useSkill`。 */
	readonly name: string;
	/** 命令参数，例如 `{ skillId }`。 */
	readonly args?: unknown;
};

/** 输入控制器接收的一项托拉姆输入。 */
export type ToramInput =
	| ({ readonly kind: "state" } & ToramInputState)
	| ({ readonly kind: "command" } & ToramInputCommand);
