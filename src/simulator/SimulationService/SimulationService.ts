import { createId } from "@paralleldrive/cuid2";
import type { GameRegistry } from "../core/GameSystem/GameSystem";
import type { BatchSimulationTask, ExperimentRecord } from "./BatchSimulation/BatchSimulation";
import { BatchWorkerPool } from "./BatchSimulation/BatchWorker";
import { InteractiveSimulation, type InteractiveSimulationSpec } from "./InteractiveSimulation/InteractiveSimulation";

/** 模拟服务的构造配置。 */
export interface SimulationServiceConfig {
	/** 游戏注册表；交互式模拟按方案中的游戏标识取得游戏系统的类。 */
	readonly games: GameRegistry;
	/** 批量 worker 文件的地址；该文件装配游戏注册表并调用 `serveBatchWorker`。 */
	readonly batchWorkerUrl: string;
	/** 批量 worker 数量上限。 */
	readonly maxBatchWorkers?: number;
}

/**
 * 模拟系统运行资源的持有者：至多一个交互式模拟，以及执行批量实验的 worker 池。
 *
 * 设计见 [SimulationService.md](./SimulationService.md)。
 */
export class SimulationService {
	private current: InteractiveSimulation | null = null;

	/** 正在创建交互式模拟；创建完成前同样拒绝第二次创建。 */
	private creating = false;

	private readonly games: GameRegistry;

	private readonly batchPool: BatchWorkerPool;

	constructor(config: SimulationServiceConfig) {
		this.games = config.games;
		this.batchPool = new BatchWorkerPool({ workerUrl: config.batchWorkerUrl, maxWorkers: config.maxBatchWorkers });
	}

	/** 启动 worker 池；应用启动时调用一次。 */
	start(): void {
		this.batchPool.start();
	}

	/**
	 * 创建交互式模拟。
	 *
	 * @param spec 渲染器与执行位置
	 * @returns 游戏系统处于停止状态的交互式模拟
	 * @throws 已有交互式模拟时抛出错误
	 */
	async createInteractive(spec: InteractiveSimulationSpec): Promise<InteractiveSimulation> {
		if (this.current !== null || this.creating) {
			throw new Error("已有交互式模拟；先关闭再创建。");
		}
		this.creating = true;
		try {
			this.current = await InteractiveSimulation.create(createId(), spec, this.games);
			return this.current;
		} finally {
			this.creating = false;
		}
	}

	/** 当前交互式模拟；没有时返回 null。 */
	get interactive(): InteractiveSimulation | null {
		return this.current;
	}

	/**
	 * 关闭当前交互式模拟。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	async closeInteractive(): Promise<void> {
		const current = this.current;
		this.current = null;
		await current?.dispose();
	}

	/**
	 * 提交一个批量实验，交给 worker 池执行。
	 *
	 * @param task 方案、终止条件与记录声明
	 * @returns 实验结束后的运行记录
	 * @throws 服务尚未启动，或任务在 worker 中失败、超时时抛出错误
	 */
	submitBatch(task: BatchSimulationTask): Promise<ExperimentRecord> {
		return this.batchPool.run(task);
	}

	/**
	 * 关闭交互式模拟与 worker 池。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	async dispose(): Promise<void> {
		try {
			await this.closeInteractive();
		} finally {
			await this.batchPool.shutdown();
		}
	}
}
