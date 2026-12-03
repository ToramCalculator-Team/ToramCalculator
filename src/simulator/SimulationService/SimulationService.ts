import { createId } from "@paralleldrive/cuid2";
import type { ExecutionPlacement } from "../InteractiveSimulation/GameSystemHost/GameSystemHost";
import { InteractiveSimulation, type InteractiveSimulationSpec } from "../InteractiveSimulation/InteractiveSimulation";

/** 业务创建一次模拟所需的内容。 */
export type SimulationConfig = Omit<InteractiveSimulationSpec, "execution">;

/** 管理多个模拟实例的创建和销毁。 */
export class SimulationService {
	private readonly instances = new Map<string, InteractiveSimulation>();

	constructor(private readonly execution: ExecutionPlacement) {}

	/**
	 * 创建并登记一个模拟实例。
	 *
	 * @param config 业务提供的模拟内容：输入控制器、渲染器、游戏实现与初始状态
	 * @returns 游戏系统已装载、处于停止状态的模拟实例
	 */
	async createInstance(config: SimulationConfig): Promise<InteractiveSimulation> {
		const id = createId();
		if (this.instances.has(id)) throw new Error(`InteractiveSimulation ID 冲突: ${id}`);

		const instance = await InteractiveSimulation.create(id, { ...config, execution: this.execution });
		this.instances.set(id, instance);
		return instance;
	}

	/**
	 * 按标识取得当前实例。
	 *
	 * @param instanceId 模拟实例标识
	 * @returns 当前实例；实例不存在时返回 null
	 */
	getInstance(instanceId: string): InteractiveSimulation | null {
		return this.instances.get(instanceId) ?? null;
	}

	/**
	 * 销毁并移除指定实例。
	 *
	 * @param instanceId 模拟实例标识
	 * @returns 资源释放完成的 Promise
	 */
	async closeInstance(instanceId: string): Promise<void> {
		const instance = this.instances.get(instanceId);
		if (!instance) return;
		await instance.dispose();
		this.instances.delete(instanceId);
	}

	/**
	 * 销毁服务持有的全部实例。
	 *
	 * @returns 所有实例资源释放完成的 Promise
	 */
	async dispose(): Promise<void> {
		const instances = [...this.instances.values()];
		const results = await Promise.allSettled(instances.map((instance) => instance.dispose()));
		this.instances.clear();
		const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
		if (errors.length === 1) throw errors[0];
		if (errors.length > 1) throw new AggregateError(errors, "模拟服务关闭时有多个实例释放失败。");
	}
}
