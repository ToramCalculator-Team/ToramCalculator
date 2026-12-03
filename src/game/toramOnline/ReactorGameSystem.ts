import { App, type Reactor } from "~/lib/Reactor/core/reactor";
import { resetClock, setClock, type Tag, type TimeValue } from "~/lib/Reactor/core/time";
import type {
	GameState,
	GameSystem,
	GameTime,
} from "~/simulator/SimulationInstance/GameSystemHost/GameSystem/GameSystem";
import type { ClockPort } from "~/simulator/SimulationInstance/GameSystemHost/HostClock/HostClock";
import { HostClockAlarm } from "~/simulator/SimulationInstance/GameSystemHost/HostClock/HostClockAlarm";

/** 当前线程安装了宿主时钟的系统。宿主时钟是进程内唯一的物理时间源，同一时刻只能有一个系统持有。 */
let clockOwner: ReactorGameSystem | undefined;

/**
 * 托拉姆物语的游戏系统：托拉姆规则的 Reactor 实现。
 *
 * 继承 `App`，网络、输入采样与状态发布都映射到运行库的 tag 与微步上。运行状态由宿主时钟定义：
 * 时钟前进时系统被唤醒并推进，时钟暂停时唤醒不投递，系统自身不提供启停控制。
 */
export abstract class ReactorGameSystem extends App implements GameSystem {
	/** 网络根。 */
	protected root!: Reactor;

	/** 宿主时钟：物理时间源与唤醒源。 */
	protected readonly clock: ClockPort;

	/** 统一状态对象，每项逻辑工作完成后更新。 */
	public abstract readonly state: GameState;

	/** 逻辑工作完成观察者。 */
	private readonly advanceListeners = new Set<(time: GameTime) => void>();

	/** 立即唤醒的句柄；`App` 内部同一职责字段是私有的，这里单独维护。 */
	private immediateHandle: number | undefined;

	private disposed = false;

	/**
	 * @param clock 宿主时钟
	 * @param executionTimeout 运行超时；不提供时不自动结束
	 * @param keepAlive 队列空时是否保持运行
	 * @param fast 是否跳过物理时间等待
	 */
	constructor(clock: ClockPort, executionTimeout?: TimeValue, keepAlive = false, fast = false) {
		super(executionTimeout, keepAlive, fast);
		if (clockOwner !== undefined && !clockOwner.disposed) {
			throw new Error("同一线程只允许一个活动的 ReactorGameSystem：宿主时钟是唯一物理时间源。");
		}
		this.clock = clock;
		clockOwner = this;

		// 物理时间源：App 的时间门、起始时刻、物理 Origin 与截止期都读它。
		setClock(clock);

		// 唤醒源：App 的等待改由宿主时钟安排与取消，运行库内不再使用真实定时器。
		(this as unknown as { _alarm: HostClockAlarm })._alarm = new HostClockAlarm(clock);
	}

	/**
	 * 完成装配。由宿主在装载时调用一次。
	 *
	 * 此后系统的推进只由宿主时钟的唤醒投递驱动。
	 */
	public initialize(): void {
		this.buildNetwork();
		this._start();
	}

	/** 建立网络、输入采样器与采集器。 */
	protected abstract buildNetwork(): void;

	/** 推进一项逻辑工作。只应在时钟暂停时调用。 */
	public stepToNext(): GameTime | null {
		if (this._peekNextTag() == null) {
			return null;
		}
		return this.toGameTime(this._stepToNextTag());
	}

	public getCurrentTime(): GameTime {
		return this.toGameTime(this._getCurrentTag());
	}

	public getNextTime(): GameTime | null {
		const tag = this._peekNextTag();
		return tag === undefined ? null : this.toGameTime(tag);
	}

	public onAdvance(listener: (time: GameTime) => void): () => void {
		this.advanceListeners.add(listener);
		return () => {
			this.advanceListeners.delete(listener);
		};
	}

	/**
	 * 释放运行时资源：取消等待并解除宿主时钟在当前线程的安装。
	 *
	 * 运行状态不由这里改变，由宿主时钟的启停决定。
	 */
	public dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		this._alarm.unset();
		this.cancelImmediate();
		if (clockOwner === this) {
			clockOwner = undefined;
			resetClock();
		}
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
	 * `App` 在物理时间已越过下一项工作时调用这里，用于排空积压的逻辑时刻。
	 * 运行库原实现使用真实定时器；这里改由宿主时钟安排，因此时钟暂停即可停住系统。
	 */
	protected override _requestImmediateInvocationOfNext(): void {
		if (this._sleepSuspended || this.immediateHandle !== undefined) {
			return;
		}
		this.immediateHandle = this.clock.setTimeout(0, () => {
			this.immediateHandle = undefined;
			this.stepToNext();
		});
	}

	private cancelImmediate(): void {
		if (this.immediateHandle !== undefined) {
			this.clock.clearTimeout(this.immediateHandle);
			this.immediateHandle = undefined;
		}
	}

	/**
	 * 标签与 `GameTime` 的互转。
	 *
	 * `timeMs` 是逻辑时刻，`cursor` 在同一时刻内定序。
	 */
	protected toGameTime(tag: Tag): GameTime {
		return { timeMs: tag.time.toMilliseconds(), cursor: tag.microstep };
	}
}
