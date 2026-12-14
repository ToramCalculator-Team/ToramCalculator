import { InPort, OutPort } from "../core/port";
import { Reactor } from "../core/reactor";

/** 父级写入 input，out 可在 Mutation 中连接到动态创建的同级实例。 */
export class Relay<T> extends Reactor {
	readonly input = new InPort<T>(this);
	readonly out = new OutPort<T>(this);

	constructor(parent: Reactor) {
		super(parent);
		this.addReaction([this.input], [this.input, this.writable(this.out)], function (input, out) {
			const value = input.get();
			if (value !== undefined) out.set(value);
		});
	}
}
