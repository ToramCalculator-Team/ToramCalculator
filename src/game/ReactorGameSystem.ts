import { HostClockAlarm } from "~/game/HostClockAlarm";
import { App } from "~/lib/Reactor/core/reactor";
import { type Clock, type Tag, TimeValue } from "~/lib/Reactor/core/time";
import type { EventBus } from "~/runtime/Event/EventBus";
import type { ClockPort, GameState, GameSystem, GameTime } from "~/simulator/GameSystem/GameSystem";

/** 推进方式与对应的时间来源。 */
export type ReactorTiming = { mode: "FixedStep"; clock: ClockPort } | { mode: "Continuous" };

/** 连续推进时的物理时间源：恒为零点，使逻辑时刻从 0 起算，与宿主时钟下的起点一致。 */
const continuousTimeSource: Clock = { now: () => TimeValue.zero() };

/** 连续推进时单次任务的时间预算，单位毫秒；用完后让出事件循环。 */
const CONTINUOUS_SLICE_MS = 12;

/** 安排一个不受定时器最小延迟限制的任务。 */
function scheduleTask(task: () => void): void {
	if (typeof MessageChannel === "undefined") {
		setTimeout(task, 0);
		return;
	}
	const channel = new MessageChannel();
	channel.port1.onmessage = () => {
		channel.port1.close();
		task();
	};
	channel.port2.postMessage(0);
}

/**
 * `GameSystem` 的 Reactor 实现。
 *
 * 继承 `App`，子类在构造函数中建立反应器网络。推进方式在构造时确定：
 * `FixedStep` 下系统只被宿主时钟的唤醒驱动，时钟暂停即停住；
 * `Continuous` 下系统不等待时间，自行连续推进直到没有工作或被释放。
 */
export abstract class ReactorGameSystem extends App implements GameSystem {
	/** 统一状态对象。 */
	public abstract readonly state: GameState;

	/** 宿主时钟；连续推进时没有时钟。 */
	private readonly clock: ClockPort | undefined;

	/** 逻辑工作完成观察者。 */
	private readonly advanceListeners = new Set<(time: GameTime) => void>();

	/** 宿主时钟上的立即唤醒句柄。 */
	private immediateHandle: number | undefined;

	/** 连续推进：已安排下一次任务。 */
	private sliceScheduled = false;

	/** 连续推进：正在一次任务内循环推进，期间的唤醒请求由循环自身承接。 */
	private sliceRunning = false;

	/** 连续推进：正在启动；期间运行库的推进请求被搁置，使 `initialize` 返回时系统停在起始时刻。 */
	private starting = false;

	private disposed = false;

	/**
	 * @param timing 推进方式；`FixedStep` 时携带宿主时钟
	 * @param executionTimeout 运行超时；不提供时不自动结束
	 */
	constructor(timing: ReactorTiming, executionTimeout?: TimeValue) {
		// FixedStep 下队列为空时保持运行，等待后续输入；Continuous 下队列为空即运行结束。
		super(executionTimeout, timing.mode === "FixedStep", timing.mode === "Continuous");

		if (timing.mode === "Continuous") {
			this._clock = continuousTimeSource;
			return;
		}

		const clock = timing.clock;
		this.clock = clock;

		// 物理时间源：App 的时间门、起始时刻与截止期都读它。
		this._clock = clock;

		// 唤醒源：App 的等待改由宿主时钟安排与取消，运行库内不再使用真实定时器。
		(this as unknown as { _alarm: HostClockAlarm })._alarm = new HostClockAlarm(clock, () => this.drainCurrentTime());
	}

	public initialize(): void {
		this.starting = this.clock === undefined;
		this._start();
		this.starting = false;
		this.drainCurrentTime();
		if (this.clock === undefined) {
			this.requestSlice();
		}
	}

	/**
	 * 处理下一项工作。
	 *
	 * 快速模式下运行库在启动后会立即处理下一个时刻；启动期间搁置这次请求，由 `initialize` 在返回后安排。
	 */
	protected override _next(): void {
		if (this.starting) {
			return;
		}
		super._next();
	}

	public getLastWorkTime(): GameTime {
		return this.toGameTime(this._getCurrentTag());
	}

	public getNextWorkTime(): GameTime | null {
		const tag = this._peekNextTag();
		return tag === undefined ? null : this.toGameTime(tag);
	}

	/**
	 * 系统当前所处的时刻：位于上一项工作与下一项工作之间，随时钟前进。
	 *
	 * 时钟越过尚未处理的工作时停在下一项工作的时刻，状态在此之前有效。
	 * 状态采集器用它对连续量求值。连续推进时没有时钟，取上一项工作的时刻。
	 */
	public getCurrentTime(): GameTime {
		const lastWork = this.getLastWorkTime();
		if (this.clock === undefined) {
			return lastWork;
		}
		const next = this.getNextWorkTime();
		const nowMs = this.clock.nowMs();
		const timeMs = next === null ? nowMs : Math.min(nowMs, next.timeMs);
		return timeMs > lastWork.timeMs ? { timeMs, cursor: 0 } : lastWork;
	}

	public onAdvance(listener: (time: GameTime) => void): () => void {
		this.advanceListeners.add(listener);
		return () => {
			this.advanceListeners.delete(listener);
		};
	}

	public onEvent(selection: string, listener: (payload: unknown) => void): () => void {
		const separator = selection.lastIndexOf(".");
		if (separator <= 0) {
			throw new Error(`事件选择需要写成"所有权路径.事件名": ${selection}`);
		}
		return this.getEventBus(selection.slice(0, separator)).subscribe(selection.slice(separator + 1), (event) =>
			listener(event.payload),
		);
	}

	/**
	 * 按所有权路径取得对应实体的事件总线；有事件的子类覆盖。
	 *
	 * @param path 所有权路径
	 * @throws 路径没有对应的实体时抛出错误
	 */
	protected getEventBus(path: string): EventBus {
		throw new Error(`所有权路径没有对应的实体: ${path}`);
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		this._alarm.unset();
		this.cancelImmediate();
	}

	/**
	 * 逻辑工作完成。
	 *
	 * `App` 只在当前逻辑时间没有后续微步时调用这里。
	 */
	protected override _tagComplete(tag: Tag): void {
		super._tagComplete(tag);
		if (this.advanceListeners.size === 0) {
			return;
		}
		const time = this.toGameTime(tag);
		for (const listener of this.advanceListeners) {
			listener(time);
		}
	}

	/**
	 * 取消唤醒。
	 *
	 * `App` 取消等待与运行时收尾都走这里；立即唤醒由本类维护，必须一并取消。
	 */
	protected override _cancelWakeups(): void {
		super._cancelWakeups();
		this.cancelImmediate();
	}

	protected override _cancelNext(): void {
		super._cancelNext();
		this.cancelImmediate();
	}

	/**
	 * 立即唤醒。
	 *
	 * `App` 在不需要等待就能处理下一项工作时调用这里。`FixedStep` 下由宿主时钟安排，
	 * 因此时钟暂停即可停住系统；`Continuous` 下进入连续推进。
	 */
	protected override _requestImmediateInvocationOfNext(): void {
		if (this._sleepSuspended || this.disposed) {
			return;
		}
		if (this.clock === undefined) {
			this.requestSlice();
			return;
		}
		if (this.immediateHandle !== undefined) {
			return;
		}
		this.immediateHandle = this.clock.setTimeout(0, () => {
			this.immediateHandle = undefined;
			this._next();
			this.drainCurrentTime();
		});
	}

	/** 把 tag 映射为逻辑时刻：`timeMs` 是时刻，`cursor` 在同一时刻内定序。 */
	protected toGameTime(tag: Tag): GameTime {
		return { timeMs: tag.time.toMilliseconds(), cursor: tag.microstep };
	}

	/**
	 * 同步执行当前逻辑时刻剩余的全部微步。
	 *
	 * 每次唤醒之后调用，使一个逻辑时刻的全部工作在同一次任务内完成：
	 * 外部读取因此只会看到时刻之间的状态，不会看到微步之间的中间状态。
	 * 只处理与当前时刻相同的工作，之后的时刻仍由时钟按时唤醒。
	 */
	private drainCurrentTime(): void {
		while (!this.disposed) {
			const current = this._getCurrentTag();
			const next = this._peekNextTag();
			if (next === undefined || !next.time.isEqualTo(current.time)) {
				return;
			}
			this._next();
			if (this._getCurrentTag().isSimultaneousWith(current)) {
				return;
			}
		}
	}

	/** 连续推进：安排下一次任务。循环推进期间的请求由循环自身承接。 */
	private requestSlice(): void {
		if (this.sliceRunning || this.sliceScheduled) {
			return;
		}
		this.sliceScheduled = true;
		scheduleTask(() => {
			this.sliceScheduled = false;
			this.runSlice();
		});
	}

	/**
	 * 连续推进：在时间预算内逐项完成逻辑工作，预算用完后让出事件循环再继续。
	 *
	 * 每次让出都落在逻辑时刻之间。
	 */
	private runSlice(): void {
		const deadline = performance.now() + CONTINUOUS_SLICE_MS;
		let progressed = true;
		this.sliceRunning = true;
		try {
			while (!this.disposed && this._peekNextTag() !== undefined) {
				const before = this._getCurrentTag();
				this._next();
				if (this._getCurrentTag().isSimultaneousWith(before)) {
					progressed = false;
					break;
				}
				const next = this._peekNextTag();
				const timeSettled = next === undefined || !next.time.isEqualTo(this._getCurrentTag().time);
				if (timeSettled && performance.now() >= deadline) {
					break;
				}
			}
		} finally {
			this.sliceRunning = false;
		}
		if (progressed && !this.disposed && this._peekNextTag() !== undefined) {
			this.requestSlice();
		}
	}

	private cancelImmediate(): void {
		if (this.immediateHandle !== undefined) {
			this.clock?.clearTimeout(this.immediateHandle);
			this.immediateHandle = undefined;
		}
	}
}
