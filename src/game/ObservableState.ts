import type { GameState } from "~/simulator/GameSystem/GameSystem";

/**
 * 统一状态对象的构造器。
 *
 * 状态对象不保存数据副本：每个字段路径对应一个读取函数，读取时直接取反应器自己持有的值。
 * 路径是对外契约，观察者按路径选择字段；读取函数是内部实现，可以随反应器的实现调整。
 *
 * ```typescript
 * observables.define("members.p1.hp", () => member.attributes.get("hp"));
 * system.state["members.p1.hp"]; // 读取时求值
 * ```
 */
export class ObservableState {
	/** 统一状态对象：以字段路径为键的只读视图。 */
	readonly view: GameState = {};

	/**
	 * 登记一个可观察字段。
	 *
	 * @param path 字段路径
	 * @param read 读取函数；只读，不改变任何状态
	 * @throws 路径已登记时抛出错误
	 */
	define(path: string, read: () => unknown): void {
		if (Object.hasOwn(this.view, path)) {
			throw new Error(`可观察字段重复登记: ${path}`);
		}
		Object.defineProperty(this.view, path, { get: read, enumerable: true });
	}
}
