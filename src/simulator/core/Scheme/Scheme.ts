import type { GameInput } from "../GameSystem/GameInputModule";
import type { GameState } from "../GameSystem/GameSystem";

/** 一条输入指令。 */
export interface TimedCommand {
	/** 指令生效的逻辑时刻，单位毫秒。 */
	readonly timeMs: number;
	/** 一项输入：状态或命令。 */
	readonly input: GameInput;
}

/** 一个方案：一次运行的全部输入。设计见 [Scheme.md](./Scheme.md)。 */
export interface Scheme {
	/** 游戏标识，执行端据此从游戏注册表取得游戏系统的类。 */
	readonly gameId: string;
	/** 初始状态，含随机种子。 */
	readonly initialState: GameState;
	/** 输入指令队列，按逻辑时刻排列。 */
	readonly commands: readonly TimedCommand[];
}
