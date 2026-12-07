import type { GameInput } from "~/simulator/core/Input/GameInput";
import { createInputBuffer, type InputBufferCapacity, writeInput } from "../InputBuffer/InputBuffer";

/** 输入缓冲的容量。 */
const CAPACITY: InputBufferCapacity = { stateBytes: 1024, commandLogBytes: 1024 * 1024 };

/** 接收用户输入并发布到输入缓冲的控制器。 */
export class InputWriter {
	/** 输入缓冲，创建时交给宿主。 */
	readonly buffer: SharedArrayBuffer = createInputBuffer(CAPACITY);

	/**
	 * 接收一项用户输入并写入输入缓冲。
	 *
	 * @param input 一项输入：状态或命令
	 * @throws 输入类型未知、状态超出状态槽容量或命令日志已满时抛出错误
	 */
	receive(input: GameInput): void {
		writeInput(this.buffer, input);
	}

	/** 释放输入缓冲。 */
	dispose(): void {}
}
