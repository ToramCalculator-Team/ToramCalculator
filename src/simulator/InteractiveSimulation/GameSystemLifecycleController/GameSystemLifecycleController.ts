import { createActor, setup } from "xstate";
import { GameSystemLifecycleStateGraph } from "./GameSystemLifecycleStateGraph";

export type GameSystemLifecycleCommand = "start" | "pause" | "resume" | "stop";
export type GameSystemLifecycleState = keyof typeof GameSystemLifecycleStateGraph;

/** 宿主提供的运行操作；`TStartOptions` 是启动操作的参数，`TStopResult` 是停止操作交回的结果。 */
export interface GameSystemLifecycleOperations<TStartOptions = void, TStopResult = void> {
	/**
	 * 启动游戏系统逻辑时间。
	 *
	 * @param options 这次运行的启动参数
	 * @returns 宿主确认操作完成的 Promise
	 */
	start(options: TStartOptions): Promise<void>;

	/**
	 * 暂停游戏系统逻辑时间。
	 *
	 * @returns 宿主确认操作完成的 Promise
	 */
	pause(): Promise<void>;

	/**
	 * 恢复游戏系统逻辑时间。
	 *
	 * @returns 宿主确认操作完成的 Promise
	 */
	resume(): Promise<void>;

	/**
	 * 停止游戏系统逻辑时间。
	 *
	 * @returns 宿主停止后交回的结果
	 */
	stop(): Promise<TStopResult>;
}

const machine = setup({
	types: {
		events: {} as { type: GameSystemLifecycleCommand },
	},
}).createMachine({
	id: "game-system-lifecycle",
	initial: "Stopped",
	states: GameSystemLifecycleStateGraph,
});

/** 管理游戏系统运行状态，把已接受的运行命令交给宿主并在确认后更新状态。 */
export class GameSystemLifecycleController<TStartOptions = void, TStopResult = void> {
	private readonly actor: ReturnType<typeof createActor<typeof machine>>;

	private pending = false;

	private disposed = false;

	constructor(private readonly operations: GameSystemLifecycleOperations<TStartOptions, TStopResult>) {
		this.actor = createActor(machine);
		this.actor.start();
	}

	/**
	 * 启动游戏系统逻辑时间。
	 *
	 * @param options 这次运行的启动参数
	 * @returns 宿主确认操作完成的 Promise
	 * @throws 当前状态不接受启动，或另一条运行命令仍在执行时抛出错误
	 */
	start(options: TStartOptions): Promise<void> {
		return this.run("start", () => this.operations.start(options));
	}

	/**
	 * 暂停游戏系统逻辑时间。
	 *
	 * @returns 宿主确认操作完成的 Promise
	 * @throws 当前状态不接受暂停，或另一条运行命令仍在执行时抛出错误
	 */
	pause(): Promise<void> {
		return this.run("pause", () => this.operations.pause());
	}

	/**
	 * 恢复游戏系统逻辑时间。
	 *
	 * @returns 宿主确认操作完成的 Promise
	 * @throws 当前状态不接受恢复，或另一条运行命令仍在执行时抛出错误
	 */
	resume(): Promise<void> {
		return this.run("resume", () => this.operations.resume());
	}

	/**
	 * 停止游戏系统逻辑时间。
	 *
	 * @returns 宿主停止后交回的结果
	 * @throws 当前状态不接受停止，或另一条运行命令仍在执行时抛出错误
	 */
	stop(): Promise<TStopResult> {
		return this.run("stop", () => this.operations.stop());
	}

	/**
	 * 读取当前运行状态。
	 *
	 * @returns 宿主已确认的运行状态
	 */
	getState(): GameSystemLifecycleState {
		return this.actor.getSnapshot().value as GameSystemLifecycleState;
	}

	/** 停止状态机。 */
	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.actor.stop();
	}

	private async run<T>(command: GameSystemLifecycleCommand, operation: () => Promise<T>): Promise<T> {
		if (this.disposed) {
			throw new Error("游戏系统生命周期控制器已销毁。");
		}
		if (this.pending) {
			throw new Error("上一条游戏系统运行命令尚未完成。");
		}
		const snapshot = this.actor.getSnapshot();
		if (!snapshot.can({ type: command })) {
			throw new Error(`游戏系统状态 ${String(snapshot.value)} 不接受命令 ${command}。`);
		}

		this.pending = true;
		try {
			const result = await operation();
			if (!this.disposed) {
				this.actor.send({ type: command });
			}
			return result;
		} finally {
			this.pending = false;
		}
	}
}
