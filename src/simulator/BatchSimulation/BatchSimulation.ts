import type { GameImplementationRegistry } from "../GameSystem/GameImplementation";
import { type FieldSeries, Recorder } from "../Observer/Recorder";
import {
	type TerminationConditions,
	TerminationObserver,
	type TerminationResult,
} from "../Observer/TerminationObserver";
import type { Scheme } from "../Scheme/Scheme";

/** 一次批量运行。 */
export interface BatchSimulationTask {
	/** 待验证的方案。 */
	readonly scheme: Scheme;
	/** 终止条件。 */
	readonly termination: TerminationConditions;
	/** 参与记录的字段：统一状态对象的字段路径。 */
	readonly recording: readonly string[];
}

/** 运行记录。 */
export interface ExperimentRecord {
	/** 每个字段一条变化点序列。 */
	readonly series: readonly FieldSeries[];
	/** 终止原因与终止时的逻辑时刻。 */
	readonly termination: TerminationResult;
}

/**
 * 运行一次批量实验：连续推进一个方案到终止条件，返回运行记录。
 *
 * 设计见 [BatchSimulation.md](./BatchSimulation.md)。
 *
 * @param task 方案、终止条件与记录声明
 * @param games 游戏实现注册表
 * @returns 运行记录
 * @throws 注册表中没有方案的游戏实现标识时抛出错误
 */
export async function runBatchSimulation(
	task: BatchSimulationTask,
	games: GameImplementationRegistry,
): Promise<ExperimentRecord> {
	const { scheme } = task;
	const game = games[scheme.gameId];
	if (game === undefined) {
		throw new Error(`游戏实现注册表中没有: ${scheme.gameId}`);
	}

	const gameSystem = game.createGameSystem({
		mode: "Continuous",
		input: game.createScriptedInputReader(scheme.commands),
		initialState: scheme.initialState,
	});
	let termination: TerminationObserver | undefined;
	try {
		// 记录器先订阅：终止时刻的状态先被记录，终止观察者随后上报
		const recorder = new Recorder(gameSystem, task.recording);
		const observer = new TerminationObserver(gameSystem, task.termination);
		termination = observer;
		const result = await new Promise<TerminationResult>((resolve) => {
			observer.onTerminate((terminated) => {
				// 在这次通知内释放，之后不再有新的工作与变化点
				gameSystem.dispose();
				resolve(terminated);
			});
			gameSystem.initialize();
			recorder.sample();
			observer.check();
		});
		return { series: recorder.close(), termination: result };
	} finally {
		termination?.dispose();
		gameSystem.dispose();
	}
}
