import { InPort } from "~/lib/Reactor/core/port";
import { Reactor } from "~/lib/Reactor/core/reactor";
import { EventBus } from "~/runtime/Event/EventBus";
import type { GameState } from "~/simulator/core/GameSystem/GameSystem";
import type { ObservableState } from "~/simulator/core/GameSystem/ObservableState";
import type { ToramInputCommand, ToramInputState } from "../Input/ToramInput";

/**
 * 托拉姆物语的网络根：成员、区域与被动结构的容器。
 *
 * 网络在构造期按场景数据建立，构造完成后形状固定。设计见 [World.md](./World.md)。
 */
// TODO: 旧的 World.ts 移除后，本文件改名为 World.ts
export class World extends Reactor {
	/** 控制器输入的连续量：在输入反应器发布状态的 tag 上有值。 */
	readonly inputState = new InPort<ToramInputState>(this);

	/** 控制器输入的离散命令：每个微步一条。 */
	readonly inputCommand = new InPort<ToramInputCommand>(this);

	/** 所有权路径到事件总线的索引；成员与区域按场景数据构造时写入。 */
	private readonly eventBuses = new Map<string, EventBus>();

	/**
	 * @param container 所属反应器
	 * @param scenario 场景初始化数据
	 * @param observables 可观察字段的登记处；成员与区域在构造时登记自己的字段
	 */
	constructor(
		container: Reactor,
		protected readonly scenario: GameState | undefined,
		protected readonly observables: ObservableState,
	) {
		super(container);

		// TODO: 临时的事件总线与事件，用于打通事件观察链路；成员与区域实现后按各自的所有权路径登记自己的总线，并删除这里的总线
		// TODO: 运行中创建的实体（召唤物、区域）如何被订阅：由父级总线发布创建事件，或允许订阅父级路径
		const eventBus = new EventBus();
		this.eventBuses.set("world", eventBus);

		// TODO: 伤害结算以带来源的修饰符写入属性容器，属性的来源构成登记为可观察字段，供记录器按来源收集
		// TODO: 临时的可观察字段，用于打通观察链路；成员与区域实现后按各自的所有权路径登记字段，并删除这里的字段
		let latestInputState: ToramInputState | null = null;
		let commandCount = 0;
		observables.define("world.inputState", () => latestInputState);
		observables.define("world.commandCount", () => commandCount);

		// TODO: 输入转接到 target 指向的成员，由成员的状态机消费；届时删除这两个打印日志的反应
		this.addReaction([this.inputState], [this.inputState], function (this, inputState) {
			const tag = this.util.getCurrentTag();
			console.log(`[World] 输入状态 @${this.util.getElapsedLogicalTime()} 微步 ${tag.microstep}`, inputState.get());
			latestInputState = inputState.get() ?? null;
		});
		this.addReaction([this.inputCommand], [this.inputCommand], function (this, inputCommand) {
			const tag = this.util.getCurrentTag();
			console.log(`[World] 输入命令 @${this.util.getElapsedLogicalTime()} 微步 ${tag.microstep}`, inputCommand.get());
			commandCount += 1;
			eventBus.publish({ name: "commandReceived", payload: inputCommand.get() });
		});
	}

	/**
	 * 按所有权路径取得对应反应器的事件总线。
	 *
	 * @param path 所有权路径
	 * @throws 路径没有对应的反应器时抛出错误
	 */
	getEventBus(path: string): EventBus {
		const bus = this.eventBuses.get(path);
		if (bus === undefined) {
			throw new Error(`所有权路径没有对应的反应器: ${path}`);
		}
		return bus;
	}
}
