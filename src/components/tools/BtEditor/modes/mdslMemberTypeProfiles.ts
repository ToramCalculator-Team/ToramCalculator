import type { BtKind, MemberType } from "@db/schema/enums";
import { CommonControlBehaviorActionPool } from "~/game/toramOnline/World/actors/Member/ControlBehavior/NodeMethods/ActionMethods";
import { CommonControlBehaviorConditionPool } from "~/game/toramOnline/World/actors/Member/ControlBehavior/NodeMethods/ConditionMethods";
import { CommonEffectActionPool } from "~/game/toramOnline/World/actors/Member/EffectBehavior/NodeMethods/ActionMethods";
import { CommonEffectConditionPool } from "~/game/toramOnline/World/actors/Member/EffectBehavior/NodeMethods/ConditionMethods";
import { DefaultMemberRuntime } from "~/game/toramOnline/World/actors/Member/types";
import { MobControlBehaviorActionPool } from "~/game/toramOnline/World/actors/Member/types/Mob/ControlBehavior/NodeMethods/ActionMethods";
import { MobControlBehaviorConditionPool } from "~/game/toramOnline/World/actors/Member/types/Mob/ControlBehavior/NodeMethods/ConditionMethods";
import { MobEffectActionPool } from "~/game/toramOnline/World/actors/Member/types/Mob/EffectBehavior/NodeMethods/ActionMethods";
import { MobEffectConditionPool } from "~/game/toramOnline/World/actors/Member/types/Mob/EffectBehavior/NodeMethods/ConditionMethods";
import { PlayerControlBehaviorActionPool } from "~/game/toramOnline/World/actors/Member/types/Player/ControlBehavior/NodeMethods/ActionMethods";
import { PlayerControlBehaviorConditionPool } from "~/game/toramOnline/World/actors/Member/types/Player/ControlBehavior/NodeMethods/ConditionMethods";
import { PlayerEffectActionPool } from "~/game/toramOnline/World/actors/Member/types/Player/EffectBehavior/NodeMethods/ActionMethods";
import { PlayerEffectConditionPool } from "~/game/toramOnline/World/actors/Member/types/Player/EffectBehavior/NodeMethods/ConditionMethods";
import { mergePools } from "~/runtime/BehaviorTree/NodeMethods/mergePools";
import type { MdslCallablePool } from "./mdslIntellisense";

export type MdslProfileConfig = {
	memberType: MemberType;
	treeKind: BtKind;
	actionPool: MdslCallablePool;
	conditionPool: MdslCallablePool;
	propertyObject: Record<string, unknown>;
};

const profileByMemberType = (
	memberType: MemberType,
	treeKind: BtKind,
): Pick<MdslProfileConfig, "actionPool" | "conditionPool"> => {
	if (treeKind === "control") {
		switch (memberType) {
			case "Player":
				return {
					actionPool: mergePools(CommonControlBehaviorActionPool, PlayerControlBehaviorActionPool),
					conditionPool: mergePools(CommonControlBehaviorConditionPool, PlayerControlBehaviorConditionPool),
				};
			case "Mob":
				return {
					actionPool: mergePools(CommonControlBehaviorActionPool, MobControlBehaviorActionPool),
					conditionPool: mergePools(CommonControlBehaviorConditionPool, MobControlBehaviorConditionPool),
				};
			default:
				return {
					actionPool: CommonControlBehaviorActionPool,
					conditionPool: CommonControlBehaviorConditionPool,
				};
		}
	}

	switch (memberType) {
		case "Player":
			return {
				actionPool: mergePools(CommonEffectActionPool, PlayerEffectActionPool),
				conditionPool: mergePools(CommonEffectConditionPool, PlayerEffectConditionPool),
			};
		case "Mob":
			return {
				actionPool: mergePools(CommonEffectActionPool, MobEffectActionPool),
				conditionPool: mergePools(CommonEffectConditionPool, MobEffectConditionPool),
			};
		default:
			return { actionPool: CommonEffectActionPool, conditionPool: CommonEffectConditionPool };
	}
};

/** 根据行为树用途和 MemberType 获取对应的 MDSL IntelliSense 配置。 */
export const getMdslProfileConfig = (memberType: MemberType, treeKind: BtKind): MdslProfileConfig => ({
	memberType,
	treeKind,
	...profileByMemberType(memberType, treeKind),
	propertyObject: DefaultMemberRuntime,
});
