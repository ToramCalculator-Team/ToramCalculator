import type { TimedCommand } from "../Scheme/Scheme";
import type { GameInputBatch, GameInputModule, GameInputPayload } from "./GameInputModule";

/** 同一逻辑时刻的一批输入，连同它的时刻。 */
interface TimedBatch {
	readonly timeMs: number;
	state: GameInputPayload | undefined;
	readonly commands: GameInputPayload[];
}

/** 把输入指令队列按时刻分批：同一时刻的状态取最后一项，命令保持顺序。 */
function toBatches(commands: readonly TimedCommand[]): TimedBatch[] {
	const batches: TimedBatch[] = [];
	for (const { timeMs, input } of commands) {
		let batch = batches.at(-1);
		if (batch === undefined || timeMs !== batch.timeMs) {
			if (!Number.isInteger(timeMs) || timeMs < (batch?.timeMs ?? 0)) {
				throw new Error(`输入指令的时刻需要是按顺序排列的非负整数毫秒: ${timeMs}`);
			}
			batch = { timeMs, state: undefined, commands: [] };
			batches.push(batch);
		}
		const { kind, ...payload } = input;
		if (kind === "state") {
			batch.state = payload;
		} else if (kind === "command") {
			batch.commands.push(payload);
		} else {
			throw new Error(`未知的输入类型: ${String(kind)}`);
		}
	}
	return batches;
}

/**
 * 回放器：回放输入指令队列的输入模块。
 *
 * 把方案的输入指令队列按时刻分批，每一批的时刻就是指令的时刻；批量模拟与交互式模拟的回放都使用它。
 *
 * 设计见 [InputReplayer.md](./InputReplayer.md)。
 */
export class InputReplayer implements GameInputModule {
	private readonly batches: readonly TimedBatch[];

	/**
	 * @param commands 方案的输入指令队列
	 * @throws 指令的时刻不是按顺序排列的非负整数毫秒，或输入类型未知时抛出错误
	 */
	constructor(commands: readonly TimedCommand[]) {
		this.batches = toBatches(commands);
	}

	timeMsOf(index: number): number | null {
		return this.batches[index]?.timeMs ?? null;
	}

	read(index: number): GameInputBatch {
		const batch = this.batches[index];
		if (batch === undefined) {
			throw new Error(`输入指令队列中没有第 ${index} 批输入。`);
		}
		return batch;
	}
}
