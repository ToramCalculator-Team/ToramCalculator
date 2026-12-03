/** 输入控制器的构造配置。 */
export interface GameInputDesign {
	/**
	 * 创建输入缓冲。
	 *
	 * @returns 可供输入控制器与宿主共享的输入缓冲
	 */
	createBuffer(): SharedArrayBuffer;

	/**
	 * 把一份输入写入输入缓冲。
	 *
	 * @param buffer 输入控制器创建的输入缓冲
	 * @param input 用户操作或游戏指令
	 */
	write(buffer: SharedArrayBuffer, input: unknown): void;
}

/** 接收用户输入并发布到输入缓冲的控制器。 */
export class GameInputController {
	/** 输入缓冲，创建时交给宿主。 */
	readonly buffer: SharedArrayBuffer;

	constructor(private readonly design: GameInputDesign) {
		this.buffer = design.createBuffer();
	}

	/**
	 * 接收一项用户输入并写入输入缓冲。
	 *
	 * @param input 用户操作或游戏指令
	 */
	receive(input: unknown): void {
		this.design.write(this.buffer, input);
	}

	/** 释放输入缓冲。 */
	dispose(): void {}
}
