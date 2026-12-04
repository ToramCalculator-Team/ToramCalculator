import { createId } from "@paralleldrive/cuid2";
import {
	type BatchSimulationTask,
	type ExperimentRecord,
	runBatchSimulation,
} from "../BatchSimulation/BatchSimulation";
import type { GameImplementationRegistry } from "../GameSystem/GameImplementation";
import { InteractiveSimulation, type InteractiveSimulationSpec } from "../InteractiveSimulation/InteractiveSimulation";

/** 模拟服务的构造配置。 */
export interface SimulationServiceConfig {
	/** 游戏实现注册表；批量实验按方案中的标识取得游戏实现。 */
	readonly games: GameImplementationRegistry;
}

/**
 * 模拟系统运行资源的持有者：至多一个交互式模拟，以及批量实验的执行入口。
 *
 * 设计见 [SimulationService.md](./SimulationService.md)。
 */
export class SimulationService {
	private current: InteractiveSimulation | null = null;

	/** 正在创建交互式模拟；创建完成前同样拒绝第二次创建。 */
	private creating = false;

	constructor(private readonly config: SimulationServiceConfig) {}

	/**
	 * 创建交互式模拟。
	 *
	 * @param spec 输入控制器、渲染器、游戏实现与执行位置
	 * @returns 游戏系统处于停止状态的交互式模拟
	 * @throws 已有交互式模拟时抛出错误
	 */
	async createInteractive(spec: InteractiveSimulationSpec): Promise<InteractiveSimulation> {
		if (this.current !== null || this.creating) {
			throw new Error("已有交互式模拟；先关闭再创建。");
		}
		this.creating = true;
		try {
			this.current = await InteractiveSimulation.create(createId(), spec);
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
	 * 提交一个批量实验。
	 *
	 * @param task 方案、终止条件与记录声明
	 * @returns 实验结束后的运行记录
	 */
	submitBatch(task: BatchSimulationTask): Promise<ExperimentRecord> {
		// TODO: 交给 worker 池执行；目前在当前线程运行
		return runBatchSimulation(task, this.config.games);
	}

	/**
	 * 关闭交互式模拟。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	async dispose(): Promise<void> {
		await this.closeInteractive();
	}
}
