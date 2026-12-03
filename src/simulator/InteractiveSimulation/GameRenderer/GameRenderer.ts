import type { ObserverDeclaration } from "../GameSystemHost/GameSystemHost";

/** 游戏数据呈现端。 */
export interface GameRenderer {
	/**
	 * 为一个观察者的输出缓冲创建消费端。
	 *
	 * @param declaration 消费端的数据选择与采样配置
	 * @param output 观察者创建并写入的输出缓冲
	 * @returns 停止读取与呈现的清理函数
	 */
	consume(declaration: ObserverDeclaration, output: SharedArrayBuffer): () => void;

	/**
	 * 释放全部消费端与呈现资源。
	 *
	 * @returns 资源释放完成的 Promise
	 */
	dispose(): Promise<void>;
}

/** 渲染器构造入口。 */
export type GameRendererFactory = () => GameRenderer;
