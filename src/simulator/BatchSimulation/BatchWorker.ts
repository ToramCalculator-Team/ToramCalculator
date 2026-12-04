import { WorkerPool } from "~/lib/workerPool/WorkerPool";
import type { GameImplementationRegistry } from "../GameSystem/GameImplementation";
import { type BatchSimulationTask, type ExperimentRecord, runBatchSimulation } from "./BatchSimulation";

/** worker 完成握手、可以接收任务时发出的系统消息类型。 */
const READY = "batch_worker_ready";

/**
 * worker 入口：在当前 worker 中按注册表执行池分配的批量任务。
 *
 * 应用的 worker 文件装配注册表后调用一次。
 *
 * @param games 游戏实现注册表
 */
export function serveBatchWorker(games: GameImplementationRegistry): void {
	const scope = globalThis as unknown as { onmessage: ((event: MessageEvent) => void) | null };
	scope.onmessage = (event) => {
		const init = event.data as { type?: unknown; port?: MessagePort };
		if (init.type !== "init" || init.port === undefined) {
			return;
		}
		const port = init.port;
		port.onmessage = (message: MessageEvent<{ belongToTaskId: string; payload: BatchSimulationTask }>) => {
			const { belongToTaskId, payload } = message.data;
			runBatchSimulation(payload, games).then(
				(result) => port.postMessage({ belongToTaskId, result }),
				(error: unknown) =>
					port.postMessage({ belongToTaskId, error: error instanceof Error ? error.message : String(error) }),
			);
		};
		port.postMessage({ type: READY, data: null });
	};
}

/** 批量任务池的构造配置。 */
export interface BatchWorkerPoolConfig {
	/** 批量 worker 文件的地址；该文件装配游戏实现注册表并调用 `serveBatchWorker`。 */
	readonly workerUrl: string;
	/** worker 数量上限。 */
	readonly maxWorkers?: number;
	/** 单个任务的超时，单位毫秒。 */
	readonly taskTimeoutMs?: number;
}

/**
 * 批量任务池：把任务分配给空闲的 worker，返回运行记录。
 *
 * 设计见 [BatchSimulation.md](./BatchSimulation.md)。
 */
export class BatchWorkerPool {
	private readonly pool: WorkerPool<"batch", { batch: BatchSimulationTask }, "normal">;

	constructor(config: BatchWorkerPoolConfig) {
		this.pool = new WorkerPool({
			workerUrl: config.workerUrl,
			priority: ["normal"],
			// 确定性任务重试仍会失败
			maxRetries: 0,
			...(config.maxWorkers === undefined ? {} : { maxWorkers: config.maxWorkers }),
			...(config.taskTimeoutMs === undefined ? {} : { taskTimeout: config.taskTimeoutMs }),
			isWorkerReadyMessage: (message) => message.type === READY,
		});
	}

	/** 创建 worker。 */
	start(): void {
		this.pool.start();
	}

	/**
	 * 运行一个批量任务。
	 *
	 * @param task 方案、终止条件与记录声明
	 * @returns 运行记录
	 * @throws 任务在 worker 中失败或超时时抛出错误
	 */
	async run(task: BatchSimulationTask): Promise<ExperimentRecord> {
		const result = await this.pool.executeTask("batch", task, "normal");
		if (!result.success) {
			throw new Error(result.error);
		}
		return result.data as ExperimentRecord;
	}

	/**
	 * 终止全部 worker。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	shutdown(): Promise<void> {
		return this.pool.shutdown();
	}
}
