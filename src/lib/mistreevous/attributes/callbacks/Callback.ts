import type { Agent } from "../../Agent";
import { Attribute, type AttributeDetails } from "../Attribute";

/**
 * Details of a node callback attribute.
 */
export type CallbackAttributeDetails = {
	/** The name of the agent function that is called. */
	calls: string;
} & AttributeDetails;

/**
 * A base node callback attribute.
 */
export abstract class Callback extends Attribute<CallbackAttributeDetails> {
	/**
	 * @param type The node attribute type.
	 * @param args The array of decorator argument definitions.
	 * @param functionName The name of the agent function to call.
	 */
	constructor(
		type: string,
		args: any[],
		private functionName: string,
		resolveProperty?: (path: string) => unknown,
	) {
		super(type, args, resolveProperty);
	}

	/**
	 * Gets the name of the agent function to call.
	 */
	getFunctionName = () => this.functionName;

	/**
	 * Gets the attribute details.
	 */
	getDetails(): CallbackAttributeDetails {
		return {
			type: this.type,
			args: this.args,
			calls: this.getFunctionName(),
		};
	}

	/**
	 * Attempt to call the agent function that this callback refers to.
	 * @param agent The agent.
	 */
	abstract callAgentFunction: (agent: Agent, isSuccess: boolean, isAborted: boolean) => void;
}
