import { EventCollector } from "~/game/EventCollector";
import { StateCollector } from "~/game/StateCollector";
import type { GameImplementation } from "~/simulator/InteractiveSimulation/GameSystemHost/GameSystemHost";
import { ToramGameSystem } from "./GameSystem";
import { createToramInputReader } from "./Input/ToramInput";

/** 托拉姆物语的游戏实现，交给交互式模拟装载。 */
export const toramGame: GameImplementation = {
	createInputReader: createToramInputReader,

	createGameSystem: (environment) => new ToramGameSystem(environment),

	createObserver(gameSystem, declaration) {
		if (!(gameSystem instanceof ToramGameSystem)) {
			throw new Error("观察者只能接在托拉姆物语的游戏系统上。");
		}
		return declaration.kind === "state"
			? new StateCollector(gameSystem, declaration)
			: new EventCollector(gameSystem, declaration);
	},
};
