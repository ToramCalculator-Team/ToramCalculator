import type { GameRegistry } from "~/simulator/core/GameSystem/GameSystem";
import { ToramGameSystem } from "./toramOnline/GameSystem";

/** 游戏注册表：主线程与批量 worker 使用同一份。 */
export const gameRegistry: GameRegistry = {
	toram: ToramGameSystem,
};
