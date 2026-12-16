export type AttributeDetails = {
	/** The attribute type. */
	type: string;

	/** The attribute arguments. */
	args: any[];
};

/**
 * A base node attribute.
 */
export abstract class Attribute<TAttributeDetails extends AttributeDetails = AttributeDetails> {
	/**
	 * @param type The node attribute type.
	 * @param args The array of attribute arguments.
	 * @param resolveProperty 解析 agent 上不存在的 `$` 属性引用。
	 */
	constructor(
		public type: string,
		public args: any[],
		protected resolveProperty?: (path: string) => unknown,
	) {}

	/**
	 * Gets the attribute details.
	 */
	abstract getDetails(): TAttributeDetails;
}
