import type { GameRegistry } from "../../core/GameSystem/GameSystem";
import { type FieldSeries, Recorder } from "../../core/Observer/Recorder";
import {
	type TerminationConditions,
	TerminationObserver,
	type TerminationResult,
} from "../../core/Observer/TerminationObserver";
import type { Scheme } from "../../core/Scheme/Scheme";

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
 * 运行一次批量实验：把方案的输入指令队列交给游戏系统，处理到终止条件成立或没有后续工作，返回运行记录。
 *
 * 设计见 [BatchSimulation.md](./BatchSimulation.md)。
 *
 * @param task 方案、终止条件与记录声明
 * @param games 游戏注册表
 * @returns 运行记录
 * @throws 注册表中没有方案的游戏标识，或输入指令队列不合法时抛出错误
 */
export async function runBatchSimulation(task: BatchSimulationTask, games: GameRegistry): Promise<ExperimentRecord> {
	const { scheme } = task;
	const Game = games[scheme.gameId];
	if (Game === undefined) {
		throw new Error(`游戏注册表中没有: ${scheme.gameId}`);
	}

	const gameSystem = new Game({ initialState: scheme.initialState });
	let observer: TerminationObserver | undefined;
	try {
		// 记录器先订阅：终止时刻的状态先被记录，终止观察者随后上报
		const recorder = new Recorder(gameSystem, task.recording);
		observer = new TerminationObserver(gameSystem, task.termination);
		let termination: TerminationResult | undefined;
		observer.onTerminate((terminated) => {
			termination = terminated;
			// 在这次通知内释放，之后不再有新的工作与变化点
			gameSystem.dispose();
		});
		gameSystem.initialize();
		gameSystem.advance(scheme.commands);
		termination ??= { reason: "workExhausted", timeMs: gameSystem.getLastWorkTime().timeMs };
		return { series: recorder.close(), termination };
	} finally {
		observer?.dispose();
		gameSystem.dispose();
	}
}
