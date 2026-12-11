import type { GameSystemEnvironment } from "~/simulator/core/GameSystem/GameSystem";
import { ReactorGameSystem } from "~/simulator/core/GameSystem/ReactorGameSystem";
import type { ToramInputCommand, ToramInputState } from "./Input/ToramInput";
import { World } from "./World/WorldReactor";

/**
 * 托拉姆物语的游戏系统。
 *
 * 装配输入反应器与世界网络，并把世界内登记的可观察字段作为统一状态对象暴露。
 */
export class ToramGameSystem extends ReactorGameSystem<ToramInputState, ToramInputCommand> {
	private readonly world: World;

	/**
	 * @param environment 场景初始化数据
	 */
	constructor(environment: GameSystemEnvironment) {
		super();
		this.world = new World(this, environment.initialState, this.observables, (source) => this.createEventBus(source));

		this._connect(this.input.stateOut, this.world.inputState);
		this._connect(this.input.commandOut, this.world.inputCommand);
	}
}
