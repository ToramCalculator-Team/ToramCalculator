import type { GameInputReader, GameInputSnapshot } from "../GameSystem/GameSystem";
import type { TimedCommand } from "../Scheme/Scheme";

/**
 * 创建脚本输入读取端：每次读取给出生效时刻不晚于读取时刻的指令。
 *
 * @param commands 方案的输入指令队列，按逻辑时刻排列
 * @returns 每次读取返回最新状态与上次读取之后到期的命令；尚无到期指令时返回 null
 */
export function createScriptedInputReader(commands: readonly TimedCommand[]): GameInputReader {
	let next = 0;
	let state: unknown = null;

	return {
		read(timeMs: number): GameInputSnapshot | null {
			const due: unknown[] = [];
			for (let entry = commands[next]; entry !== undefined && entry.timeMs <= timeMs; entry = commands[next]) {
				next += 1;
				const { kind, ...payload } = entry.input;
				if (kind === "state") {
					state = payload;
				} else if (kind === "command") {
					due.push(payload);
				} else {
					throw new Error(`未知的输入类型: ${String(kind)}`);
				}
			}
			return next === 0 ? null : { sequence: next, state, commands: due };
		},
	};
}
