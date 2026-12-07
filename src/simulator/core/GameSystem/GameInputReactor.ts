import { Action } from "~/lib/Reactor/core/action";
import { OutPort } from "~/lib/Reactor/core/port";
import { Reactor } from "~/lib/Reactor/core/reactor";
import { Origin, TimeValue } from "~/lib/Reactor/core/time";
import type { Sched, Write } from "~/lib/Reactor/core/types";
import type { GameInputModule, GameInputPayload } from "./GameInputModule";

/**
 * 输入反应器：把输入模块的输入批次发布到反应器网络。
 *
 * 在每一批的时刻读取这一批：状态在该时刻的第 0 个微步写到状态出口，
 * 命令依次占后续微步写到命令出口。负载的类型由类型参数给出。
 *
 * 设计见 [GameInputReactor.md](./GameInputReactor.md)。
 */
export class GameInputReactor<
	TState extends GameInputPayload = GameInputPayload,
	TCommand extends GameInputPayload = GameInputPayload,
> extends Reactor {
	/** 状态出口：只在发布状态的那个 tag 上有值。 */
	readonly stateOut = new OutPort<TState>(this);

	/** 命令出口：每个微步一条。 */
	readonly commandOut = new OutPort<TCommand>(this);

	/** 下一批输入到期；值是这一批的序号。 */
	private readonly nextBatch = new Action<number>(this, Origin.logical);

	/** 下一条命令到期；值是这条命令。 */
	private readonly nextCommand = new Action<TCommand>(this, Origin.logical);

	/**
	 * @param container 所属反应器
	 * @param input 执行环境给出的输入模块
	 */
	constructor(container: Reactor, input: GameInputModule) {
		super(container);
		/** 已读出、尚未写到命令出口的命令。 */
		const pending: TCommand[] = [];

		/** 在当前逻辑时刻发布一批输入，并把下一批调度到它的时刻。 */
		const publish = (
			index: number,
			timeMs: number,
			stateOut: Write<TState>,
			nextCommand: Sched<TCommand>,
			nextBatch: Sched<number>,
		): void => {
			// 输入模块按原样传递负载，负载的类型由游戏系统给出
			const { state, commands } = input.read(index);
			if (state !== undefined) {
				stateOut.set(state as TState);
			}
			const idle = pending.length === 0;
			pending.push(...(commands as readonly TCommand[]));
			const first = pending[0];
			if (idle && first !== undefined) {
				nextCommand.schedule(0, first);
			}
			const followingMs = input.timeMsOf(index + 1);
			if (followingMs !== null) {
				nextBatch.schedule(TimeValue.msec(followingMs - timeMs), index + 1);
			}
		};

		this.addReaction(
			[this.nextCommand],
			[this.nextCommand, this.writable(this.commandOut), this.schedulable(this.nextCommand)],
			function (this, current, commandOut, nextCommand) {
				const command = current.get();
				if (command === undefined) {
					return;
				}
				commandOut.set(command);
				pending.shift();
				const following = pending[0];
				if (following !== undefined) {
					nextCommand.schedule(0, following);
				}
			},
		);

		// 起始时刻的输入在启动反应里发布，与其余时刻一样落在第 0 个微步
		this.addReaction(
			[this.startup],
			[this.writable(this.stateOut), this.schedulable(this.nextCommand), this.schedulable(this.nextBatch)],
			function (this, stateOut, nextCommand, nextBatch) {
				const timeMs = input.timeMsOf(0);
				if (timeMs === null) {
					return;
				}
				if (timeMs > 0) {
					nextBatch.schedule(TimeValue.msec(timeMs), 0);
					return;
				}
				publish(0, timeMs, stateOut, nextCommand, nextBatch);
			},
		);

		this.addReaction(
			[this.nextBatch],
			[
				this.nextBatch,
				this.writable(this.stateOut),
				this.schedulable(this.nextCommand),
				this.schedulable(this.nextBatch),
			],
			function (this, due, stateOut, nextCommand, nextBatch) {
				const index = due.get();
				const timeMs = index === undefined ? null : input.timeMsOf(index);
				if (index === undefined || timeMs === null) {
					return;
				}
				publish(index, timeMs, stateOut, nextCommand, nextBatch);
			},
		);
	}
}
