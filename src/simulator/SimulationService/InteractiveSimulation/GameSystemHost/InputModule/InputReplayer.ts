import type { TimedCommand } from "~/simulator/core/Input/GameInput";
import type { GameInputModule } from "./GameInputModule";

/**
 * 回放器：在实时驱动下回放输入指令队列的输入模块。
 *
 * 每次读取给出时刻不晚于截止时刻的后续指令，指令保持自己的时刻。
 *
 * 设计见 [InputReplayer.md](./InputReplayer.md)。
 */
export class InputReplayer implements GameInputModule {
	/** 下一条尚未给出的指令的位置。 */
	private position = 0;

	/**
	 * @param commands 方案的输入指令队列，按逻辑时刻排列
	 */
	constructor(private readonly commands: readonly TimedCommand[]) {}

	read(untilMs: number): readonly TimedCommand[] {
		const start = this.position;
		while ((this.commands[this.position]?.timeMs ?? Number.POSITIVE_INFINITY) <= untilMs) {
			this.position += 1;
		}
		return this.commands.slice(start, this.position);
	}
}
