import type { EventBus } from "~/runtime/Event/EventBus";
import { GameInputReactor } from "~/simulator/GameSystem/GameInputReactor";
import type { GameState, GameSystemEnvironment } from "~/simulator/GameSystem/GameSystem";
import { ObservableState } from "~/simulator/GameSystem/ObservableState";
import { ReactorGameSystem } from "~/simulator/GameSystem/ReactorGameSystem";
import type { ToramInputCommand, ToramInputState } from "./Input/ToramInput";
import { World } from "./World/WorldReactor";

/**
 * 托拉姆物语的游戏系统。
 *
 * 装配输入反应器与世界网络，并把世界内登记的可观察字段作为统一状态对象暴露。
 */
export class ToramGameSystem extends ReactorGameSystem {
	public readonly state: GameState;

	private readonly world: World;

	/**
	 * @param environment 推进方式、输入模块与场景初始化数据
	 */
	constructor(environment: GameSystemEnvironment) {
		super(environment);
		const observables = new ObservableState();
		this.state = observables.view;

		const input = new GameInputReactor<ToramInputState, ToramInputCommand>(this, environment.input);
		this.world = new World(this, environment.initialState, observables);

		this._connect(input.stateOut, this.world.inputState);
		this._connect(input.commandOut, this.world.inputCommand);
	}

	/**
	 * 按所有权路径取得对应反应器的事件总线。
	 *
	 * @param path 所有权路径
	 * @throws 路径没有对应的反应器时抛出错误
	 */
	protected override getEventBus(path: string): EventBus {
		return this.world.getEventBus(path);
	}
}
