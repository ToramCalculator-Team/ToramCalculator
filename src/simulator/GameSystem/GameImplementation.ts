import type { GameObserver, ObserverDeclaration } from "../Observer/Observer";
import type { GameInputReader, GameState, GameSystem, GameSystemEnvironment } from "./GameSystem";

/**
 * 一个具体游戏接入模拟系统的工厂。设计见 [GameImplementation.md](./GameImplementation.md)。
 */
export interface GameImplementation {
	// TODO: 交互式模拟按方案列表装载后，初始状态来自方案，删除这个字段
	/** 交互式模拟中游戏系统的初始状态。 */
	readonly initialState?: GameState;

	/**
	 * 创建实时输入读取端。
	 *
	 * @param buffer 输入控制器创建的输入缓冲
	 * @returns 游戏系统读取输入时使用的读取端
	 */
	createInputReader(buffer: SharedArrayBuffer): GameInputReader;

	/**
	 * 构造游戏系统。
	 *
	 * @param environment 推进方式、输入读取端与初始状态
	 * @returns 构造完成、尚未初始化的游戏系统
	 */
	createGameSystem(environment: GameSystemEnvironment): GameSystem;

	/**
	 * 按消费端声明创建交互式观察者。
	 *
	 * @param gameSystem 被观察的游戏系统
	 * @param declaration 数据选择与发布配置
	 * @returns 创建了输出缓冲的观察者
	 */
	createObserver(gameSystem: GameSystem, declaration: ObserverDeclaration): GameObserver;
}

/** 游戏实现注册表：游戏实现标识到游戏实现的映射，由应用装配。 */
export type GameImplementationRegistry = Readonly<Record<string, GameImplementation>>;
