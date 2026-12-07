import type { TimedCommand } from "./GameInput";

/**
 * 输入模块：实时驱动方的输入来源。
 *
 * 驱动方每次推进前读取一次，把读到的输入交给这次运行的全部游戏系统。
 * 缓冲采集器读取实时输入，回放器回放输入指令队列。
 *
 * 设计见 [GameInputModule.md](./GameInputModule.md)。
 */
export interface GameInputModule {
	/**
	 * 读取上次读取之后、到指定时刻为止的输入。
	 *
	 * @param untilMs 这次推进的截止逻辑时刻，单位毫秒；逐次递增
	 * @returns 按时刻排列的输入指令，时刻不晚于 `untilMs`
	 */
	read(untilMs: number): readonly TimedCommand[];
}
