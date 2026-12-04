import { Action } from "~/lib/Reactor/core/action";
import { OutPort } from "~/lib/Reactor/core/port";
import { Reactor, Timer } from "~/lib/Reactor/core/reactor";
import { Origin, type Tag, type TimeValue } from "~/lib/Reactor/core/time";

/** 一次采样读到的输入：连续量取最新值，离散命令逐条消费。 */
export interface InputSnapshot<TState, TCommand> {
	/** 发布号；与上次相同表示没有新输入。 */
	readonly sequence: number;
	/** 连续量的最新值。 */
	readonly state: TState;
	/** 自上次发布以来的离散命令，按发布顺序排列。 */
	readonly commands: readonly TCommand[];
}

/** 输入源：实时源读共享缓冲，回放源读输入日志。 */
export interface InputSource<TState, TCommand> {
	/**
	 * 读取当前采样点的快照。
	 *
	 * @param tag 当前逻辑时间
	 * @returns 快照；没有可读数据时返回 null
	 */
	read(tag: Tag): InputSnapshot<TState, TCommand> | null;
}

/**
 * 网络内的输入源反应器。
 *
 * 按采样周期读取输入源：连续量写到 `stateOut`，离散命令逐条写到 `commandOut`，
 * 每条命令占同一逻辑时刻的一个微步。发布号未变化时不产生任何输出。
 */
export class InputSampler<TState, TCommand> extends Reactor {
	/** 连续量出口：只在采样到新发布的那个 tag 上有值。 */
	readonly stateOut = new OutPort<TState>(this);

	// TODO: 实现 InputSampler.md 中的 setSource 与检查点
	/** 离散命令出口：每个微步一条。 */
	readonly commandOut = new OutPort<TCommand>(this);

	private readonly timer: Timer;

	private readonly nextCommand = new Action<TCommand>(this, Origin.logical);

	/** 已读出、尚未发出的命令。 */
	private readonly pending: TCommand[] = [];

	private lastSequence: number | undefined;

	/**
	 * @param container 所属反应器
	 * @param period 采样周期
	 * @param source 输入源
	 */
	constructor(
		container: Reactor,
		period: TimeValue,
		private readonly source: InputSource<TState, TCommand>,
	) {
		super(container);
		this.timer = new Timer(this, 0, period);

		const sampler = this;
		this.addReaction(
			[this.timer],
			[this.writable(this.stateOut), this.schedulable(this.nextCommand)],
			function (this, stateOut, nextCommand) {
				const snapshot = sampler.source.read(this.util.getCurrentTag());
				if (snapshot === null || snapshot.sequence === sampler.lastSequence) {
					return;
				}
				sampler.lastSequence = snapshot.sequence;
				stateOut.set(snapshot.state);
				const idle = sampler.pending.length === 0;
				sampler.pending.push(...snapshot.commands);
				const first = sampler.pending[0];
				if (idle && first !== undefined) {
					nextCommand.schedule(0, first);
				}
			},
		);

		this.addReaction(
			[this.nextCommand],
			[this.nextCommand, this.writable(this.commandOut), this.schedulable(this.nextCommand)],
			function (this, current, commandOut, nextCommand) {
				const command = current.get();
				if (command === undefined) {
					return;
				}
				commandOut.set(command);
				sampler.pending.shift();
				const following = sampler.pending[0];
				if (following !== undefined) {
					nextCommand.schedule(0, following);
				}
			},
		);
	}
}
