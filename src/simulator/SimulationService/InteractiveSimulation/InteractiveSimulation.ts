import type { GameRenderer, GameRendererFactory } from "../../core/GameRenderer/GameRenderer";
import type { GameRegistry } from "../../core/GameSystem/GameSystem";
import type { TimedCommand } from "../../core/Input/GameInput";
import { GameInputController } from "../../core/Input/GameInputController";
import type { ObserverDeclaration } from "../../core/Observer/Observer";
import { type ExecutionPlacement, GameSystemHost, type GameSystemStartOptions } from "./GameSystemHost/GameSystemHost";
import { GameSystemLifecycleController } from "./GameSystemLifecycleController/GameSystemLifecycleController";

/** 一次模拟实例的创建参数。 */
export interface InteractiveSimulationSpec {
	/** 渲染器构造入口。 */
	renderer: GameRendererFactory;
	/** 宿主执行位置。 */
	execution: ExecutionPlacement;
}

/** 消费端句柄。 */
export interface ConsumerHandle {
	/**
	 * 停止消费端并移除对应观察者。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	close(): Promise<void>;
}

/** 交互式模拟的生命周期控制器：启动时给出方案与输入来源，停止时交回本次运行的输入录制。 */
export type InteractiveLifecycle = GameSystemLifecycleController<GameSystemStartOptions, readonly TimedCommand[]>;

/** 实例持有的四个组成模块。 */
interface InteractiveSimulationModules {
	input: GameInputController;
	host: GameSystemHost;
	renderer: GameRenderer;
	lifecycle: InteractiveLifecycle;
}

/** 一次可独立运行的模拟，由四个组成模块构成。 */
export class InteractiveSimulation {
	private disposed = false;

	private constructor(
		readonly id: string,
		private readonly modules: InteractiveSimulationModules,
	) {}

	/**
	 * 装配一次模拟。
	 *
	 * @param id 模拟实例标识
	 * @param spec 渲染器与执行位置
	 * @param games 游戏注册表
	 * @returns 装配完成的模拟实例
	 */
	static async create(
		id: string,
		spec: InteractiveSimulationSpec,
		games: GameRegistry,
	): Promise<InteractiveSimulation> {
		const input = new GameInputController();
		const host = await GameSystemHost.create({ execution: spec.execution, games, input: input.buffer });

		let renderer: GameRenderer;
		try {
			renderer = spec.renderer();
		} catch (error) {
			await host.dispose();
			throw error;
		}

		const lifecycle = new GameSystemLifecycleController(host);
		return new InteractiveSimulation(id, { input, host, renderer, lifecycle });
	}

	/** 游戏系统生命周期控制器。 */
	get lifecycle(): InteractiveLifecycle {
		this.assertActive();
		return this.modules.lifecycle;
	}

	/** 游戏输入控制器。 */
	get input(): GameInputController {
		this.assertActive();
		return this.modules.input;
	}

	/** 游戏渲染器。 */
	get renderer(): GameRenderer {
		this.assertActive();
		return this.modules.renderer;
	}

	/**
	 * 接入一个消费端。
	 *
	 * @param declaration 消费端的数据选择与采样配置
	 * @returns 关闭消费端与对应观察者的句柄
	 */
	async attachConsumer(declaration: ObserverDeclaration): Promise<ConsumerHandle> {
		this.assertActive();
		const registration = await this.modules.host.addObserver(declaration);
		if (this.disposed) {
			await this.modules.host.removeObserver(registration.observerId);
			throw new Error(`InteractiveSimulation 已销毁: ${this.id}`);
		}

		let stop: () => void;
		try {
			stop = this.modules.renderer.consume(declaration, registration.output);
		} catch (error) {
			await this.modules.host.removeObserver(registration.observerId);
			throw error;
		}

		let closed = false;
		return {
			close: async (): Promise<void> => {
				if (closed) return;
				closed = true;
				stop();
				await this.modules.host.removeObserver(registration.observerId);
			},
		};
	}

	/**
	 * 销毁模拟实例及其持有的全部模块与缓冲。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.disposed = true;

		const errors: unknown[] = [];
		try {
			await this.modules.renderer.dispose();
		} catch (error) {
			errors.push(error);
		}
		try {
			await this.modules.host.dispose();
		} catch (error) {
			errors.push(error);
		}
		this.modules.input.dispose();
		this.modules.lifecycle.dispose();

		if (errors.length === 1) throw errors[0];
		if (errors.length > 1) throw new AggregateError(errors, "模拟实例销毁时有多个资源释放失败。");
	}

	private assertActive(): void {
		if (this.disposed) {
			throw new Error(`InteractiveSimulation 已销毁: ${this.id}`);
		}
	}
}
