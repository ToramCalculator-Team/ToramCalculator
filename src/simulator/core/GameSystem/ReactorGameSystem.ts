import { App } from "~/lib/Reactor/core/reactor";
import { type Tag, TimeValue } from "~/lib/Reactor/core/time";
import { EventBus } from "~/runtime/Event/EventBus";
import type { GameInputPayload, TimedCommand } from "../Input/GameInput";
import { GameInputReactor } from "./GameInputReactor";
import type { GameEvent, GameState, GameSystem, GameTime } from "./GameSystem";
import { ObservableState } from "./ObservableState";

/**
 * `GameSystem` 的 Reactor 实现。
 *
 * 继承 `App`，子类在构造函数中建立反应器网络，并把输入反应器的两个出口接到自己的反应器。
 * 运行库不自行安排唤醒：事件队列只在 `advance` 内被处理，处理范围由截止时刻限定。
 *
 * 设计见 [ReactorGameSystem.md](./ReactorGameSystem.md)。
 */
export abstract class ReactorGameSystem<
		TState extends GameInputPayload = GameInputPayload,
		TCommand extends GameInputPayload = GameInputPayload,
	>
	extends App
	implements GameSystem
{
	/** 可观察字段的登记处；实体创建时登记自己的字段，移除时注销。 */
	protected readonly observables = new ObservableState();

	/** 统一状态对象：登记处的只读视图。 */
	public readonly state: GameState = this.observables.view;

	/** 输入反应器：子类把它的出口接到自己的反应器。 */
	protected readonly input = new GameInputReactor<TState, TCommand>(this);

	/** 逻辑工作完成观察者。 */
	private readonly advanceListeners = new Set<(time: GameTime) => void>();

	/** 事件订阅者。 */
	private readonly eventListeners = new Set<(event: GameEvent) => void>();

	/** 截止时刻：不晚于它的事件可以处理。初始化期间没有截止时刻，只执行起始 tag。 */
	private horizon = TimeValue.never();

	/** 当前逻辑时刻已有工作完成、尚未发出工作边界通知。 */
	private boundaryPending = false;

	private disposed = false;

	constructor() {
		// 快速模式：处理范围由 `_canProceed` 的截止时刻限定，不与物理时间比较。
		super(undefined, false, true);
	}

	public initialize(): void {
		this._start();
		this.boundaryPending = true;
	}

	public advance(inputs: readonly TimedCommand[], untilMs?: number): void {
		if (this.disposed) {
			return;
		}
		const horizon = untilMs === undefined ? TimeValue.forever() : TimeValue.msec(untilMs);
		if (horizon.isEarlierThan(this.horizon)) {
			throw new Error(`截止时刻需要逐次递增: ${untilMs}`);
		}
		const last = inputs.at(-1);
		if (last !== undefined && untilMs !== undefined && last.timeMs > untilMs) {
			throw new Error(`输入指令的时刻晚于截止时刻: ${last.timeMs} > ${untilMs}`);
		}
		this.input.schedule(inputs);
		this.horizon = horizon;
		for (;;) {
			const before = this.util.getCurrentTag();
			this._next();
			if (this.disposed || this.util.getCurrentTag().isSimultaneousWith(before)) {
				break;
			}
		}
		// 截止时刻之前的工作已全部完成，当前逻辑时刻不会再有输入
		this.notifyBoundary();
	}

	public getLastWorkTime(): GameTime {
		return this.toGameTime(this.util.getCurrentTag());
	}

	public onAdvance(listener: (time: GameTime) => void): () => void {
		this.advanceListeners.add(listener);
		return () => {
			this.advanceListeners.delete(listener);
		};
	}

	public onEvent(listener: (event: GameEvent) => void): () => void {
		this.eventListeners.add(listener);
		return () => {
			this.eventListeners.delete(listener);
		};
	}

	/**
	 * 为一个实体创建事件总线。
	 *
	 * @param source 实体的所有权路径
	 * @returns 事件总线；它发布的事件带上 `source` 交给游戏系统的事件订阅者
	 */
	protected createEventBus(source: string): EventBus {
		return new EventBus(({ name, payload }) => {
			const event: GameEvent = { source, name, payload };
			for (const listener of [...this.eventListeners]) {
				listener(event);
			}
		});
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		this._cancelNext();
	}

	/** 逻辑时间从 0 起算。 */
	public override _start(): void {
		this._analyzeDependencies();
		this._loadStartupReactions();
		this._determineStartAndEndOfExecution(TimeValue.zero());
		this._startExecuting();
	}

	/**
	 * 物理时间由驱动方给出：取这次推进的截止时刻。
	 *
	 * 输入序列已完整或尚未推进时没有截止时刻，取当前逻辑时刻。
	 */
	protected override _getPhysicalTime(): TimeValue {
		return this.horizon.isNever() || this.horizon.isForever() ? this.util.getCurrentLogicalTime() : this.horizon;
	}

	/**
	 * 下一个事件是否可以处理：时刻不晚于截止时刻。
	 *
	 * 下一个事件属于之后的逻辑时刻时，当前时刻的工作已经完成，先发出工作边界通知。
	 */
	protected override _canProceed(event: { tag: Tag }): boolean {
		if (this.disposed || event.tag.time.isLaterThan(this.horizon)) {
			return false;
		}
		if (event.tag.time.isLaterThan(this.util.getCurrentLogicalTime())) {
			this.notifyBoundary();
		}
		return !this.disposed;
	}

	protected override _iterationComplete(): void {
		this.boundaryPending = true;
	}

	/** 事件队列为空时停在当前 tag，等待之后的输入。 */
	protected override _onEventQueueEmpty(): void {}

	/** 推进只发生在 `advance` 内，运行库不安排唤醒。 */
	protected override _setAlarmOrYield(): void {}

	protected override _requestImmediateInvocationOfNext(): void {}

	/** 把 tag 映射为逻辑时刻：`timeMs` 是时刻，`cursor` 在同一时刻内定序。 */
	protected toGameTime(tag: Tag): GameTime {
		return { timeMs: tag.time.toMilliseconds(), cursor: tag.microstep };
	}

	/** 当前逻辑时刻有已完成的工作时，通知订阅者一次。 */
	private notifyBoundary(): void {
		if (!this.boundaryPending) {
			return;
		}
		this.boundaryPending = false;
		const time = this.getLastWorkTime();
		for (const listener of this.advanceListeners) {
			listener(time);
		}
	}
}
