import type { Agent } from "../../Agent";
import type { Attribute } from "../../attributes/Attribute";
import type { BehaviourTreeOptions } from "../../BehaviourTreeOptions";
import { State } from "../../State";
import type { Node } from "../Node";
import { Decorator } from "./Decorator";
import { assertIterationLimit } from "./IterationLimit";

/**
 * 重复节点：子节点成功后立即开始下一次迭代，直到达到目标次数；没有给出次数时无限重复。
 *
 * 迭代之间没有间隔，一次更新内连续进行；间隔由循环体内的 wait 给出。
 * 子节点保持运行时本节点保持运行，下次更新从这次迭代继续；子节点失败时本节点失败。
 */
export class Repeat extends Decorator {
	/**
	 * @param attributes The node attributes.
	 * @param options The behaviour tree options.
	 * @param iterations The number of iterations to repeat the child node.
	 * @param iterationsMin The minimum possible number of iterations to repeat the child node.
	 * @param iterationsMax The maximum possible number of iterations to repeat the child node.
	 * @param child The child node.
	 */
	constructor(
		attributes: Attribute[],
		options: BehaviourTreeOptions,
		private iterations: number | null,
		private iterationsMin: number | null,
		private iterationsMax: number | null,
		child: Node,
	) {
		super("repeat", attributes, options, child);
	}

	/**
	 * The number of target iterations to make.
	 */
	private targetIterationCount: number | null = null;

	/**
	 * The current iteration count.
	 */
	private currentIterationCount: number = 0;

	/**
	 * Called when the node is being updated.
	 * @param agent The agent.
	 */
	protected onUpdate(agent: Agent): void {
		// If this node is in the READY state then we need to reset the child and the target iteration count.
		if (this.is(State.READY)) {
			// Reset the child node.
			this.child.reset();

			// Reset the current iteration count.
			this.currentIterationCount = 0;

			// Set the target iteration count.
			this.setTargetIterationCount();
		}

		for (let iterations = 0; this.canIterate(); iterations++) {
			assertIterationLimit(this.getType(), iterations);

			// 先进入运行状态，子节点更新中守卫不满足时本节点才能被中止。
			this.setState(State.RUNNING);

			// 上一次迭代已完成时，重置子节点开始新的迭代。
			if (this.child.getState() === State.SUCCEEDED) {
				this.child.reset();
			}

			this.child.update(agent);

			if (this.child.getState() === State.FAILED) {
				this.setState(State.FAILED);
				return;
			}
			if (this.child.getState() === State.RUNNING) {
				return;
			}

			this.currentIterationCount += 1;
		}

		// 已达到目标迭代次数。
		this.setState(State.SUCCEEDED);
	}

	protected captureRuntimeState(): unknown {
		return {
			targetIterationCount: this.targetIterationCount,
			currentIterationCount: this.currentIterationCount,
		};
	}

	protected restoreRuntimeState(data: unknown): void {
		const state = readRepeatRuntimeState(data);
		this.targetIterationCount = state.targetIterationCount;
		this.currentIterationCount = state.currentIterationCount;
	}

	protected validateRuntimeState(data: unknown): void {
		readRepeatRuntimeState(data);
	}

	/**
	 * Gets the name of the node.
	 */
	getName = () => {
		if (this.iterations !== null) {
			return `重复执行 ${this.iterations}次`;
		} else if (this.iterationsMin !== null && this.iterationsMax !== null) {
			return `重复执行 ${this.iterationsMin}次-${this.iterationsMax}次`;
		} else {
			return "重复执行";
		}
	};

	/**
	 * Reset the state of the node.
	 */
	reset = () => {
		// Reset the state of this node.
		this.setState(State.READY);

		// Reset the selected target and current iteration count.
		this.targetIterationCount = null;
		this.currentIterationCount = 0;

		// Reset the child node.
		this.child.reset();
	};

	/**
	 * Gets whether an iteration can be made.
	 * @returns Whether an iteration can be made.
	 */
	private canIterate = () => {
		if (this.targetIterationCount !== null) {
			// We can iterate as long as we have not reached our target iteration count.
			return this.currentIterationCount < this.targetIterationCount;
		}

		// If neither an iteration count or a condition function were defined then we can iterate indefinitely.
		return true;
	};

	/**
	 * Sets the target iteration count.
	 */
	private setTargetIterationCount = () => {
		// Are we dealing with an explicit iteration count or will we be randomly picking a iteration count between the min and max iteration count.
		if (this.iterations !== null) {
			this.targetIterationCount = this.iterations;
		} else if (this.iterationsMin !== null && this.iterationsMax !== null) {
			// We will be picking a random iteration count between a min and max iteration count, if the optional 'random'
			// behaviour tree function option is defined then we will be using that, otherwise we will fall back to using Math.random.
			const random = typeof this.options.random === "function" ? this.options.random : Math.random;

			// Pick a random iteration count between a min and max iteration count.
			this.targetIterationCount = Math.floor(
				random() * (this.iterationsMax - this.iterationsMin + 1) + this.iterationsMin,
			);
		} else {
			this.targetIterationCount = null;
		}
	};
}

function readRepeatRuntimeState(data: unknown): {
	targetIterationCount: number | null;
	currentIterationCount: number;
} {
	if (!data || typeof data !== "object") throw new Error("repeat checkpoint data must be an object");
	const value = data as Record<string, unknown>;
	const targetIterationCount = value.targetIterationCount;
	const currentIterationCount = value.currentIterationCount;
	if (
		targetIterationCount !== null &&
		(typeof targetIterationCount !== "number" || !Number.isInteger(targetIterationCount) || targetIterationCount < 0)
	) {
		throw new Error("repeat checkpoint targetIterationCount must be a non-negative integer or null");
	}
	if (
		typeof currentIterationCount !== "number" ||
		!Number.isInteger(currentIterationCount) ||
		currentIterationCount < 0
	) {
		throw new Error("repeat checkpoint currentIterationCount must be a non-negative integer");
	}
	if (targetIterationCount !== null && currentIterationCount > targetIterationCount) {
		throw new Error("repeat checkpoint currentIterationCount cannot exceed targetIterationCount");
	}
	return {
		targetIterationCount: targetIterationCount as number | null,
		currentIterationCount,
	};
}
