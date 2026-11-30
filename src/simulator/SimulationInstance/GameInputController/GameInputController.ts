/** 游戏输入控制器依赖的宿主输入入口。 */
export interface GameInputSink {
	/**
	 * 将用户输入交给游戏系统宿主。
	 *
	 * @param input 用户输入
	 */
	submitInput(input: unknown): void;
}

/** 接收用户输入并转交给游戏系统宿主。 */
export class GameInputController {
	constructor(private readonly host: GameInputSink) {}

	/**
	 * 接收一项用户输入并交给宿主。
	 *
	 * @param input 用户操作或游戏指令
	 */
	receive(input: unknown): void {
		this.host.submitInput(input);
	}

	/** 销毁输入控制器。 */
	dispose(): void {}
}
