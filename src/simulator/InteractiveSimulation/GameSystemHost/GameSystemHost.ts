import type { GameInputReader, GameState, GameSystem, GameSystemEnvironment } from "~/simulator/GameSystem/GameSystem";
import { HostClock } from "./HostClock/HostClock";

/** 宿主的执行位置。 */
export type ExecutionPlacement = "same-thread" | "second-thread";

/** 状态观察声明。 */
export interface StateObserverDeclaration {
	kind: "state";
	/** 消费端选择的数据字段。 */
	selection: readonly string[];
	/** 采样周期，单位毫秒；真实时间，不随倍速变化。 */
	samplePeriodMs: number;
}

/** 事件观察声明。 */
export interface EventObserverDeclaration {
	kind: "event";
	/** 消费端订阅的事件名。 */
	selection: readonly string[];
	/** 事件缓冲容量，单位事件数。 */
	capacity: number;
}

/** 消费端声明的观察需求。 */
export type ObserverDeclaration = StateObserverDeclaration | EventObserverDeclaration;

/** 执行端观察者：读取游戏系统状态，按声明采样并写入自己的输出缓冲。 */
export interface GameObserver {
	/** 观察者创建并持续写入的输出缓冲。 */
	readonly output: SharedArrayBuffer;

	/**
	 * 停止采样并释放观察者。
	 *
	 * @returns 观察者资源释放完成的 Promise
	 */
	close(): Promise<void>;
}

/** 一次模拟所需的游戏实现。 */
export interface GameImplementation {
	/** 游戏系统的初始状态。 */
	readonly initialState?: GameState;

	/**
	 * 创建输入读取端。
	 *
	 * @param buffer 输入控制器创建的输入缓冲
	 * @returns 游戏系统读取输入时使用的读取端
	 */
	createInputReader(buffer: SharedArrayBuffer): GameInputReader;

	/**
	 * 构造游戏系统。
	 *
	 * @param environment 宿主时钟、输入读取端与初始状态
	 * @returns 可被宿主驱动的游戏系统
	 */
	createGameSystem(environment: GameSystemEnvironment): GameSystem;

	/**
	 * 按消费端声明创建观察者。
	 *
	 * @param gameSystem 观察者读取状态的游戏系统
	 * @param declaration 数据选择与发布配置
	 * @returns 创建了输出缓冲的观察者
	 */
	createObserver(gameSystem: GameSystem, declaration: ObserverDeclaration): GameObserver;
}

/** 观察者创建结果。 */
export interface ObserverRegistration {
	observerId: number;
	/** 观察者创建并持续写入的输出缓冲。 */
	output: SharedArrayBuffer;
}

/** 宿主创建参数。 */
export interface GameSystemHostOptions {
	/** 执行位置。 */
	execution: ExecutionPlacement;
	/** 游戏实现与初始状态。 */
	game: GameImplementation;
	/** 输入控制器输入的输入缓冲。 */
	input: SharedArrayBuffer;
}

/**
 * 游戏系统运行环境。
 *
 * 宿主装载游戏系统，提供逻辑时钟和输入读取端，按消费端声明创建观察者，并把运行命令转给时钟。
 * 运行状态由生命周期管理持有；这里只执行命令，不判断状态。执行位置在创建时确定一次。
 */
export class GameSystemHost {
	/** 逻辑时钟：随游戏系统装载而创建，每次启动都从逻辑时刻 0 开始。 */
	private clock: HostClock | undefined;

	private readonly game: GameImplementation;

	private readonly inputBuffer: SharedArrayBuffer;

	private readonly observers = new Map<number, GameObserver>();

	private nextObserverId = 1;

	private gameSystem: GameSystem | undefined;

	private disposed = false;

	private constructor(game: GameImplementation, inputBuffer: SharedArrayBuffer) {
		this.game = game;
		this.inputBuffer = inputBuffer;
	}

	/**
	 * 创建宿主。游戏系统在启动时才装载。
	 *
	 * @param options 执行位置、游戏实现与输入缓冲
	 * @returns 创建完成的宿主
	 * @throws 执行位置尚未接入时抛出错误
	 */
	static async create(options: GameSystemHostOptions): Promise<GameSystemHost> {
		if (options.execution === "second-thread") {
			// TODO: 接入第二线程执行端
			throw new Error("第二线程执行端尚未接入。");
		}
		return new GameSystemHost(options.game, options.input);
	}

	/**
	 * 装载游戏系统并启动逻辑时间。
	 *
	 * @returns 执行端确认完成的 Promise
	 * @throws 游戏系统已装载时抛出错误
	 */
	async start(): Promise<void> {
		this.assertActive();
		if (this.gameSystem !== undefined) {
			throw new Error("游戏系统已装载；先停止再启动。");
		}
		// TODO: 多方案对比：按方案列表装载多个游戏系统，共用这一份时钟与输入缓冲
		const clock = new HostClock();
		const input = this.game.createInputReader(this.inputBuffer);
		const gameSystem = this.game.createGameSystem({
			mode: "FixedStep",
			clock,
			input,
			initialState: this.game.initialState,
		});
		gameSystem.initialize();
		this.gameSystem = gameSystem;
		this.clock = clock;
		clock.resume();
	}

	/**
	 * 暂停游戏系统逻辑时间。
	 *
	 * @returns 执行端确认完成的 Promise
	 * @throws 游戏系统未装载时抛出错误
	 */
	async pause(): Promise<void> {
		this.assertActive();
		this.requireClock().pause();
	}

	/**
	 * 恢复游戏系统逻辑时间。
	 *
	 * @returns 执行端确认完成的 Promise
	 * @throws 游戏系统未装载时抛出错误
	 */
	async resume(): Promise<void> {
		this.assertActive();
		this.requireClock().resume();
	}

	/**
	 * 停住逻辑时间并卸载游戏系统。
	 *
	 * 观察者随游戏系统一起移除，重新启动后由消费端重新接入。
	 *
	 * @returns 执行端确认完成的 Promise
	 */
	async stop(): Promise<void> {
		this.assertActive();
		await this.unload();
	}

	/**
	 * 按消费端声明创建观察者。
	 *
	 * @param declaration 数据选择与发布配置
	 * @returns 观察者编号与观察者创建的输出缓冲
	 * @throws 游戏系统未装载时抛出错误
	 */
	async addObserver(declaration: ObserverDeclaration): Promise<ObserverRegistration> {
		this.assertActive();
		const gameSystem = this.requireGameSystem();
		const observer = this.game.createObserver(gameSystem, declaration);
		const observerId = this.nextObserverId;
		this.nextObserverId += 1;
		this.observers.set(observerId, observer);
		return { observerId, output: observer.output };
	}

	/**
	 * 移除观察者。
	 *
	 * @param observerId 观察者编号
	 * @returns 观察者资源释放完成的 Promise
	 */
	async removeObserver(observerId: number): Promise<void> {
		const observer = this.observers.get(observerId);
		if (!observer) return;
		this.observers.delete(observerId);
		await observer.close();
	}

	/**
	 * 释放宿主、观察者、游戏系统与时钟。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.disposed = true;
		await this.unload();
	}

	/** 停住并释放时钟，关闭观察者，卸载游戏系统。 */
	private async unload(): Promise<void> {
		const { clock, gameSystem } = this;
		this.clock = undefined;
		this.gameSystem = undefined;
		clock?.pause();
		try {
			await this.closeObservers();
		} finally {
			gameSystem?.dispose();
			clock?.dispose();
		}
	}

	private requireClock(): HostClock {
		if (this.clock === undefined) {
			throw new Error("游戏系统未装载；先启动。");
		}
		return this.clock;
	}

	private requireGameSystem(): GameSystem {
		if (this.gameSystem === undefined) {
			throw new Error("游戏系统未装载；先启动。");
		}
		return this.gameSystem;
	}

	private async closeObservers(): Promise<void> {
		const observers = [...this.observers.values()];
		this.observers.clear();
		const results = await Promise.allSettled(observers.map((observer) => observer.close()));
		const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
		if (errors.length === 1) throw errors[0];
		if (errors.length > 1) throw new AggregateError(errors, "游戏系统宿主销毁时有多个观察者释放失败。");
	}

	private assertActive(): void {
		if (this.disposed) {
			throw new Error("游戏系统宿主已销毁。");
		}
	}
}
