import type { GameInputModule } from "~/simulator/GameSystem/GameInputModule";
import type { GameRegistry, GameSystem } from "~/simulator/GameSystem/GameSystem";
import { InputReplayer } from "~/simulator/GameSystem/InputReplayer";
import { EventCollector } from "~/simulator/Observer/EventCollector";
import type { GameObserver, ObserverDeclaration } from "~/simulator/Observer/Observer";
import { StateCollector } from "~/simulator/Observer/StateCollector";
import type { Scheme, TimedCommand } from "~/simulator/Scheme/Scheme";
import { HostClock } from "./HostClock/HostClock";
import { PeriodicInputSampler } from "./PeriodicInputSampler";

/** 周期采集器的采样周期，单位毫秒：输入的可观测分辨率，也是输入延迟的上界。 */
const INPUT_SAMPLE_PERIOD_MS = 16;

/** 宿主的执行位置。 */
export type ExecutionPlacement = "same-thread" | "second-thread";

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
	/** 游戏注册表。 */
	games: GameRegistry;
	/** 输入控制器创建的输入缓冲。 */
	input: SharedArrayBuffer;
}

/** 输入来源：`live` 由周期采集器读取输入缓冲，`replay` 由回放器回放方案的输入指令队列。 */
export type InputSource = "live" | "replay";

/** 一次运行的启动参数。 */
export interface GameSystemStartOptions {
	/** 方案：游戏标识与初始状态；回放时还使用它的输入指令队列。 */
	readonly scheme: Scheme;
	/** 输入来源。 */
	readonly input: InputSource;
}

/**
 * 游戏系统运行环境。
 *
 * 宿主按方案装载游戏系统，为每次运行提供一份逻辑时钟和一个输入模块，持有输入录制，按消费端声明创建观察者，并把运行命令转给时钟。
 * 运行状态由生命周期管理持有；这里只执行命令，不判断状态。执行位置在创建时确定一次。
 */
export class GameSystemHost {
	/** 逻辑时钟：随游戏系统装载而创建，每次启动都从逻辑时刻 0 开始。 */
	private clock: HostClock | undefined;

	private readonly games: GameRegistry;

	private readonly inputBuffer: SharedArrayBuffer;

	private readonly observers = new Map<number, GameObserver>();

	private nextObserverId = 1;

	private gameSystem: GameSystem | undefined;

	/** 本次运行的输入录制：输入模块给出的每项输入与它的时刻。 */
	private recording: readonly TimedCommand[] = [];

	private disposed = false;

	private constructor(games: GameRegistry, inputBuffer: SharedArrayBuffer) {
		this.games = games;
		this.inputBuffer = inputBuffer;
	}

	/**
	 * 创建宿主。游戏系统在启动时才装载。
	 *
	 * @param options 执行位置、游戏注册表与输入缓冲
	 * @returns 创建完成的宿主
	 * @throws 执行位置尚未接入时抛出错误
	 */
	static async create(options: GameSystemHostOptions): Promise<GameSystemHost> {
		if (options.execution === "second-thread") {
			// TODO: 接入第二线程执行端
			throw new Error("第二线程执行端尚未接入。");
		}
		return new GameSystemHost(options.games, options.input);
	}

	/**
	 * 按方案装载游戏系统并启动逻辑时间。
	 *
	 * @param options 方案与输入来源
	 * @returns 执行端确认完成的 Promise
	 * @throws 游戏系统已装载、注册表中没有方案的游戏标识，或回放的输入指令队列不合法时抛出错误
	 */
	async start(options: GameSystemStartOptions): Promise<void> {
		this.assertActive();
		if (this.gameSystem !== undefined) {
			throw new Error("游戏系统已装载；先停止再启动。");
		}
		const { scheme } = options;
		const Game = this.games[scheme.gameId];
		if (Game === undefined) {
			throw new Error(`游戏注册表中没有: ${scheme.gameId}`);
		}
		const { input, recording } = this.createInput(options);
		// TODO: 多方案对比：按方案列表装载多个游戏系统，共用这一份时钟与这一个输入模块
		const clock = new HostClock();
		let gameSystem: GameSystem;
		try {
			gameSystem = new Game({ mode: "FixedStep", clock, input, initialState: scheme.initialState });
		} catch (error) {
			clock.dispose();
			throw error;
		}
		gameSystem.initialize();
		this.gameSystem = gameSystem;
		this.clock = clock;
		this.recording = recording;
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
	 * @returns 本次运行的输入录制，可以直接作为方案的输入指令队列
	 */
	async stop(): Promise<readonly TimedCommand[]> {
		this.assertActive();
		const recording = this.recording;
		await this.unload();
		return recording;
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
		const observer =
			declaration.kind === "state"
				? new StateCollector(gameSystem, this.requireClock(), declaration)
				: new EventCollector(gameSystem, declaration);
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

	/**
	 * 按输入来源创建这次运行的输入模块，并给出输入录制。
	 *
	 * 一次运行只有一个输入模块，全部游戏系统从它读到相同的输入。
	 * 实时输入的录制由周期采集器逐项追加；回放的录制就是方案的输入指令队列。
	 */
	private createInput(options: GameSystemStartOptions): {
		input: GameInputModule;
		recording: readonly TimedCommand[];
	} {
		if (options.input === "replay") {
			const { commands } = options.scheme;
			return { input: new InputReplayer(commands), recording: commands };
		}
		const recording: TimedCommand[] = [];
		const input = new PeriodicInputSampler({
			buffer: this.inputBuffer,
			samplePeriodMs: INPUT_SAMPLE_PERIOD_MS,
			recording,
		});
		return { input, recording };
	}

	/** 停住并释放时钟，关闭观察者，卸载游戏系统。 */
	private async unload(): Promise<void> {
		const { clock, gameSystem } = this;
		this.clock = undefined;
		this.gameSystem = undefined;
		this.recording = [];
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
