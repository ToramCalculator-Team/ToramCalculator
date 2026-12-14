import type { Agent } from "../../Agent";
import type { Attribute } from "../../attributes/Attribute";
import type { BehaviourTreeOptions } from "../../BehaviourTreeOptions";
import { State } from "../../State";
import type { Node } from "../Node";
import { Decorator } from "./Decorator";
import { assertIterationLimit } from "./IterationLimit";

/**
 * 重试节点：子节点失败后立即开始下一次尝试，直到达到目标次数；没有给出次数时无限重试。
 *
 * 尝试之间没有间隔，一次更新内连续进行；间隔由循环体内的 wait 给出。
 * 子节点保持运行时本节点保持运行，下次更新从这次尝试继续；子节点成功时本节点成功。
 */
export class Retry extends Decorator {
	/**
	 * @param attributes The node attributes.
	 * @param options The behaviour tree options.
	 * @param attempts The number of attempts to retry the child node.
	 * @param attemptsMin The minimum possible number of attempts to retry the child node.
	 * @param attemptsMax The maximum possible number of attempts to retry the child node.
	 * @param child The child node.
	 */
	constructor(
		attributes: Attribute[],
		options: BehaviourTreeOptions,
		private attempts: number | null,
		private attemptsMin: number | null,
		private attemptsMax: number | null,
		child: Node,
	) {
		super("retry", attributes, options, child);
	}

	/**
	 * The number of target attempts to make.
	 */
	private targetAttemptCount: number | null = null;

	/**
	 * The current attempt count.
	 */
	private currentAttemptCount: number = 0;

	/**
	 * Called when the node is being updated.
	 * @param agent The agent.
	 */
	protected onUpdate(agent: Agent): void {
		// If this node is in the READY state then we need to reset the child and the target attempt count.
		if (this.is(State.READY)) {
			// Reset the child node.
			this.child.reset();

			// Reset the current attempt count.
			this.currentAttemptCount = 0;

			// Set the target attempt count.
			this.setTargetAttemptCount();
		}

		for (let attempts = 0; this.canAttempt(); attempts++) {
			assertIterationLimit(this.getType(), attempts);

			// 先进入运行状态，子节点更新中守卫不满足时本节点才能被中止。
			this.setState(State.RUNNING);

			// 上一次尝试已失败时，重置子节点开始新的尝试。
			if (this.child.getState() === State.FAILED) {
				this.child.reset();
			}

			this.child.update(agent);

			if (this.child.getState() === State.SUCCEEDED) {
				this.setState(State.SUCCEEDED);
				return;
			}
			if (this.child.getState() === State.RUNNING) {
				return;
			}

			this.currentAttemptCount += 1;
		}

		// 已达到目标尝试次数。
		this.setState(State.FAILED);
	}

	protected captureRuntimeState(): unknown {
		return {
			targetAttemptCount: this.targetAttemptCount,
			currentAttemptCount: this.currentAttemptCount,
		};
	}

	protected restoreRuntimeState(data: unknown): void {
		const state = readRetryRuntimeState(data);
		this.targetAttemptCount = state.targetAttemptCount;
		this.currentAttemptCount = state.currentAttemptCount;
	}

	protected validateRuntimeState(data: unknown): void {
		readRetryRuntimeState(data);
	}

	/**
	 * Gets the name of the node.
	 */
	getName = () => {
		if (this.attempts !== null) {
			return `重试 ${this.attempts}次`;
		} else if (this.attemptsMin !== null && this.attemptsMax !== null) {
			return `重试 ${this.attemptsMin}次-${this.attemptsMax}次`;
		} else {
			return "重试";
		}
	};

	/**
	 * Reset the state of the node.
	 */
	reset = () => {
		// Reset the state of this node.
		this.setState(State.READY);

		// Reset the current attempt count and the selected target.
		this.targetAttemptCount = null;
		this.currentAttemptCount = 0;

		// Reset the child node.
		this.child.reset();
	};

	/**
	 * Gets whether an attempt can be made.
	 * @returns Whether an attempt can be made.
	 */
	canAttempt = () => {
		if (this.targetAttemptCount !== null) {
			// We can attempt as long as we have not reached our target attempt count.
			return this.currentAttemptCount < this.targetAttemptCount;
		}

		// If neither an attempt count or a condition function were defined then we can attempt indefinitely.
		return true;
	};

	/**
	 * Sets the target attempt count.
	 */
	setTargetAttemptCount = () => {
		// Are we dealing with an explicit attempt count or will we be randomly picking an attempt count between the min and max attempt count.
		if (this.attempts !== null) {
			this.targetAttemptCount = this.attempts;
		} else if (this.attemptsMin !== null && this.attemptsMax !== null) {
			// We will be picking a random attempt count between a min and max attempt count, if the optional 'random'
			// behaviour tree function option is defined then we will be using that, otherwise we will fall back to using Math.random.
			const random = typeof this.options.random === "function" ? this.options.random : Math.random;

			// Pick a random attempt count between a min and max attempt count.
			this.targetAttemptCount = Math.floor(random() * (this.attemptsMax - this.attemptsMin + 1) + this.attemptsMin);
		} else {
			this.targetAttemptCount = null;
		}
	};
}

function readRetryRuntimeState(data: unknown): {
	targetAttemptCount: number | null;
	currentAttemptCount: number;
} {
	if (!data || typeof data !== "object") throw new Error("retry checkpoint data must be an object");
	const value = data as Record<string, unknown>;
	const targetAttemptCount = value.targetAttemptCount;
	const currentAttemptCount = value.currentAttemptCount;
	if (
		targetAttemptCount !== null &&
		(typeof targetAttemptCount !== "number" || !Number.isInteger(targetAttemptCount) || targetAttemptCount < 0)
	) {
		throw new Error("retry checkpoint targetAttemptCount must be a non-negative integer or null");
	}
	if (typeof currentAttemptCount !== "number" || !Number.isInteger(currentAttemptCount) || currentAttemptCount < 0) {
		throw new Error("retry checkpoint currentAttemptCount must be a non-negative integer");
	}
	if (targetAttemptCount !== null && currentAttemptCount > targetAttemptCount) {
		throw new Error("retry checkpoint currentAttemptCount cannot exceed targetAttemptCount");
	}
	return {
		targetAttemptCount: targetAttemptCount as number | null,
		currentAttemptCount,
	};
}
