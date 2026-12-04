import { ObservableState } from "~/game/ObservableState";
import { ReactorGameSystem } from "~/game/ReactorGameSystem";
import { TimeValue } from "~/lib/Reactor/core/time";
import type { EventBus } from "~/runtime/Event/EventBus";
import { InputSampler, type InputSnapshot, type InputSource } from "~/runtime/Reactor/InputSampler";
import type { GameInputReader, GameState, GameSystemEnvironment } from "~/simulator/GameSystem/GameSystem";
import type { ToramInputCommand, ToramInputState } from "./Input/ToramInput";
import { World } from "./World/WorldReactor";

/** 输入采样周期，单位毫秒：控制器输入的可观测分辨率，也是输入延迟的上界。 */
const INPUT_SAMPLE_PERIOD_MS = 16;

/**
 * 把输入读取端接成输入源。
 *
 * 读取端返回的数据来自缓冲解码，形状不符说明两侧布局不一致，直接抛错。
 */
// TODO: 读取端与游戏系统由同一个游戏实现创建；读取端能带着类型直达游戏系统时，删除这里的形状校验
// TODO: 录制：把采样到的输入连同采样时刻记下来，作为方案的输入指令队列
function toInputSource(reader: GameInputReader): InputSource<ToramInputState | null, ToramInputCommand> {
	return {
		read(tag): InputSnapshot<ToramInputState | null, ToramInputCommand> | null {
			const raw = reader.read(tag.time.toMilliseconds());
			if (raw === null) {
				return null;
			}
			const snapshot = raw as Partial<InputSnapshot<ToramInputState | null, ToramInputCommand>>;
			if (typeof snapshot.sequence !== "number" || !Array.isArray(snapshot.commands) || !("state" in snapshot)) {
				throw new Error("输入快照形状不符：需要 sequence、state 与 commands。");
			}
			return snapshot as InputSnapshot<ToramInputState | null, ToramInputCommand>;
		},
	};
}

/**
 * 托拉姆物语的游戏系统。
 *
 * 装配输入采样器与世界网络，并把世界内登记的可观察字段作为统一状态对象暴露。
 */
export class ToramGameSystem extends ReactorGameSystem {
	public readonly state: GameState;

	private readonly inputSampler: InputSampler<ToramInputState | null, ToramInputCommand>;

	private readonly world: World;

	/**
	 * @param environment 推进方式、输入读取端与场景初始化数据
	 */
	constructor(environment: GameSystemEnvironment) {
		super(environment);
		const observables = new ObservableState();
		this.state = observables.view;

		this.inputSampler = new InputSampler(
			this,
			TimeValue.msec(INPUT_SAMPLE_PERIOD_MS),
			toInputSource(environment.input),
		);
		this.world = new World(this, environment.initialState, observables);

		this._connect(this.inputSampler.stateOut, this.world.inputState);
		this._connect(this.inputSampler.commandOut, this.world.inputCommand);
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
