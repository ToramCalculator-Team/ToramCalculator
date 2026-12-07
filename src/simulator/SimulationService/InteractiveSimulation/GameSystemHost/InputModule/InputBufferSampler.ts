import type { TimedCommand } from "~/simulator/core/Input/GameInput";
import { createInputBufferReader, type InputBufferReader } from "../../InputBuffer/InputBuffer";
import type { GameInputModule } from "./GameInputModule";

/**
 * 缓冲采集器：读取实时输入的输入模块。
 *
 * 每次读取取出输入缓冲中的新输入，时刻记为这次读取的截止时刻。
 *
 * 设计见 [InputBufferSampler.md](./InputBufferSampler.md)。
 */
export class InputBufferSampler implements GameInputModule {
	private readonly reader: InputBufferReader;

	/**
	 * @param buffer 输入控制器创建的输入缓冲
	 * @throws 输入缓冲的布局版本与当前实现不一致时抛出错误
	 */
	constructor(buffer: SharedArrayBuffer) {
		this.reader = createInputBufferReader(buffer);
	}

	read(untilMs: number): readonly TimedCommand[] {
		const { state, commands } = this.reader.read();
		const inputs: TimedCommand[] = [];
		if (state !== undefined) {
			inputs.push({ timeMs: untilMs, input: { ...state, kind: "state" } });
		}
		for (const command of commands) {
			inputs.push({ timeMs: untilMs, input: { ...command, kind: "command" } });
		}
		return inputs;
	}
}
