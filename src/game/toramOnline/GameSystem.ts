import { ObservableState } from "~/game/ObservableState";
import { ReactorGameSystem } from "~/game/ReactorGameSystem";
import { TimeValue } from "~/lib/Reactor/core/time";
import { InputSampler, type InputSnapshot, type InputSource } from "~/runtime/Reactor/InputSampler";
import type { GameInputReader, GameState, GameSystemEnvironment } from "~/simulator/GameSystem/GameSystem";
import { World } from "./World/WorldReactor";

/** 输入采样周期，单位毫秒：控制器输入的可观测分辨率，也是输入延迟的上界。 */
const INPUT_SAMPLE_PERIOD_MS = 16;

/**
 * 把输入读取端接成输入源。
 *
 * 读取端返回的数据来自缓冲解码，形状不符说明两侧布局不一致，直接抛错。
 */
function toInputSource(reader: GameInputReader): InputSource<unknown, unknown> {
	return {
		read(): InputSnapshot<unknown, unknown> | null {
			const raw = reader.read();
			if (raw === null) {
				return null;
			}
			const snapshot = raw as Partial<InputSnapshot<unknown, unknown>>;
			if (typeof snapshot.sequence !== "number" || !Array.isArray(snapshot.commands) || !("state" in snapshot)) {
				throw new Error("输入快照形状不符：需要 sequence、state 与 commands。");
			}
			return snapshot as InputSnapshot<unknown, unknown>;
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

	private readonly inputSampler: InputSampler<unknown, unknown>;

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
}
