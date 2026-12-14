import type { ActionPool } from "~/runtime/BehaviorTree/NodeMethods/MethodTypes";
import type { EffectBtRuntime, EffectBtRuntimeServices } from "../../../../EffectBehavior/types";
import type { PlayerAttrNestedSchema } from "../../PlayerAttrSchema";

export const PlayerEffectActionPool = {} as const satisfies ActionPool<
	EffectBtRuntime,
	EffectBtRuntimeServices<PlayerAttrNestedSchema>
>;

export type PlayerEffectActionPool = typeof PlayerEffectActionPool;
