import { Action } from "~/lib/Reactor/core/action";
import { OutPort } from "~/lib/Reactor/core/port";
import { Reactor } from "~/lib/Reactor/core/reactor";
import { Origin, TimeValue } from "~/lib/Reactor/core/time";
import type { GameInputPayload, TimedCommand } from "../Input/GameInput";

/** 同一逻辑时刻的一批输入。 */
interface InputBatch<TState, TCommand> {
	readonly timeMs: number;
	/** 这一时刻的状态：取最后一项；没有时为 undefined。 */
	state: TState | undefined;
	/** 这一时刻的命令，保持顺序。 */
	readonly commands: TCommand[];
}

/**
 * 输入反应器：把带时刻的输入发布到反应器网络。
 *
 * 同一时刻的输入作为一批到达：状态在这一批到达的微步写到状态出口，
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

	/** 一批输入到期；值是这一批。 */
	private readonly nextBatch = new Action<InputBatch<TState, TCommand>>(this, Origin.logical);

	/** 下一条命令到期；值是这条命令。 */
	private readonly nextCommand = new Action<TCommand>(this, Origin.logical);

	/**
	 * @param container 所属反应器
	 */
	constructor(container: Reactor) {
		super(container);
		/** 已到达、尚未写到命令出口的命令。 */
		const pending: TCommand[] = [];

		this.addReaction(
			[this.nextBatch],
			[this.nextBatch, this.writable(this.stateOut), this.schedulable(this.nextCommand)],
			function (this, due, stateOut, nextCommand) {
				const batch = due.get();
				if (batch === undefined) {
					return;
				}
				if (batch.state !== undefined) {
					stateOut.set(batch.state);
				}
				const idle = pending.length === 0;
				pending.push(...batch.commands);
				const first = pending[0];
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
				pending.shift();
				const following = pending[0];
				if (following !== undefined) {
					nextCommand.schedule(0, following);
				}
			},
		);
	}

	/**
	 * 把一段输入排到各自的逻辑时刻。在两次推进之间调用。
	 *
	 * @param inputs 按时刻排列的输入指令
	 * @throws 指令的时刻不是按顺序排列的非负整数毫秒、早于当前逻辑时刻，或输入类型未知时抛出错误
	 */
	schedule(inputs: readonly TimedCommand[]): void {
		const nowMs = this.util.getElapsedLogicalTime().toMilliseconds();
		const nextBatch = this.schedulable(this.nextBatch);
		for (const batch of this.toBatches(inputs, nowMs)) {
			nextBatch.schedule(TimeValue.msec(batch.timeMs - nowMs), batch);
		}
	}

	/** 把输入按时刻分批：同一时刻的状态取最后一项，命令保持顺序。 */
	private toBatches(inputs: readonly TimedCommand[], nowMs: number): InputBatch<TState, TCommand>[] {
		const batches: InputBatch<TState, TCommand>[] = [];
		for (const { timeMs, input } of inputs) {
			let batch = batches.at(-1);
			if (batch === undefined || timeMs !== batch.timeMs) {
				if (!Number.isInteger(timeMs) || timeMs < (batch?.timeMs ?? 0)) {
					throw new Error(`输入指令的时刻需要是按顺序排列的非负整数毫秒: ${timeMs}`);
				}
				if (timeMs < nowMs) {
					throw new Error(`输入指令的时刻早于当前逻辑时刻: ${timeMs} < ${nowMs}`);
				}
				batch = { timeMs, state: undefined, commands: [] };
				batches.push(batch);
			}
			// 负载按原样传递，类型由游戏系统给出
			const { kind, ...payload } = input;
			if (kind === "state") {
				batch.state = payload as unknown as TState;
			} else if (kind === "command") {
				batch.commands.push(payload as unknown as TCommand);
			} else {
				throw new Error(`未知的输入类型: ${String(kind)}`);
			}
		}
		return batches;
	}
}
