/** 一条已发生的领域事实。 */
export interface DomainEvent<TPayload = unknown> {
	readonly name: string;
	readonly payload: TPayload;
}

/**
 * 单个游戏反应器作用域内的事件总线。
 *
 * 发布在当前调用中同步交给匹配的订阅者，发布结束后不保留事件。设计见 [EventBus.md](./EventBus.md)。
 */
// TODO: 发布与订阅入口对照游戏包的事件目录校验名称与负载
export class EventBus {
	private readonly listeners = new Map<string, Set<(event: DomainEvent) => void>>();

	/**
	 * @param outlet 每条事件发布时先交给它，再分发给订阅者
	 */
	constructor(private readonly outlet?: (event: DomainEvent) => void) {}

	/**
	 * 订阅一个事件名。
	 *
	 * @param name 事件名
	 * @param listener 事件发布时同步调用
	 * @returns 取消订阅的函数
	 */
	subscribe<TPayload>(name: string, listener: (event: DomainEvent<TPayload>) => void): () => void {
		const entry = listener as (event: DomainEvent) => void;
		let listeners = this.listeners.get(name);
		if (listeners === undefined) {
			listeners = new Set();
			this.listeners.set(name, listeners);
		}
		listeners.add(entry);
		return () => {
			listeners.delete(entry);
		};
	}

	/**
	 * 发布一条事实。
	 *
	 * @param event 事件名与负载
	 */
	publish<TPayload>(event: DomainEvent<TPayload>): void {
		this.outlet?.(event);
		const listeners = this.listeners.get(event.name);
		if (listeners === undefined) {
			return;
		}
		for (const listener of [...listeners]) {
			listener(event);
		}
	}
}
