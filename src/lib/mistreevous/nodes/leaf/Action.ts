import type { ActionResult, Agent } from "../../Agent";
import type { Attribute } from "../../attributes/Attribute";
import type { BehaviourTreeOptions } from "../../BehaviourTreeOptions";
import { Lookup } from "../../Lookup";
import { State } from "../../State";
import type { NodeDetails } from "../Node";
import { Leaf } from "./Leaf";

/**
 * 动作叶子节点。
 * 这表示行为的即时或持续状态。
 */
export class Action extends Leaf {
	/**
	 * @param attributes 节点属性。
	 * @param options 行为树选项。
	 * @param actionName 动作名称。
	 * @param actionArguments 动作参数数组。
	 */
	constructor(
		attributes: Attribute[],
		options: BehaviourTreeOptions,
		private actionName: string,
		public actionArguments: any[],
	) {
		super("action", attributes, options);
	}

	/**
	 * 当节点被更新时调用。
	 * @param agent 代理对象。
	 */
	protected onUpdate(agent: Agent): void {
		// 尝试获取动作函数的调用器。
		const actionFuncInvoker = Lookup.getFuncInvoker(agent, this.actionName, this.options.resolveProperty);

		// 动作函数应该已定义。
		if (actionFuncInvoker === null) {
			throw new Error(
				`cannot update action node as the action '${this.actionName}' function is not defined on the agent and has not been registered`,
			);
		}

		let actionFunctionResult: ActionResult;

		try {
			// 调用动作函数，其结果是完成状态；节点应保持运行时为 RUNNING 或 undefined。
			actionFunctionResult = actionFuncInvoker(this.actionArguments) as ActionResult;
		} catch (error) {
			// 抛出了未捕获的错误。
			if (error instanceof Error) {
				throw new Error(`action function '${this.actionName}' threw: ${error.stack}`);
			} else {
				throw new Error(`action function '${this.actionName}' threw: ${error}`);
			}
		}

		if ((actionFunctionResult as unknown) instanceof Promise) {
			throw new Error(`action function '${this.actionName}' returned a Promise; actions must return synchronously`);
		}

		// 验证返回值。
		this.validateUpdateResult(actionFunctionResult);

		// 设置此节点的状态，undefined 表示节点保持运行。
		this.setState(actionFunctionResult || State.RUNNING);
	}

	/**
	 * 获取节点的名称。
	 */
	getName = () => `动作 ${this.actionName}`;

	/**
	 * 获取此节点实例的详细信息。
	 * @returns 此节点实例的详细信息。
	 */
	public getDetails(): NodeDetails {
		return {
			...super.getDetails(),
			args: this.actionArguments,
		};
	}

	/**
	 * 当此节点的状态改变时调用。
	 * @param previousState 之前的节点状态。
	 */
	protected onStateChanged(previousState: State): void {
		this.options.onNodeStateChange?.({
			id: this.uid,
			type: this.getType(),
			args: this.actionArguments,
			while: this.attributes.while?.getDetails(),
			until: this.attributes.until?.getDetails(),
			entry: this.attributes.entry?.getDetails(),
			exit: this.attributes.exit?.getDetails(),
			previousState,
			state: this.getState(),
		});
	}

	/**
	 * 验证更新函数调用的结果。
	 * @param result 更新函数调用的结果。
	 */
	private validateUpdateResult = (result: ActionResult) => {
		switch (result) {
			case State.SUCCEEDED:
			case State.FAILED:
			case State.RUNNING:
			case undefined:
				return;
			default:
				throw new Error(
					`expected action function '${this.actionName}' to return an optional State.SUCCEEDED or State.FAILED value but returned '${result}'`,
				);
		}
	};
}
