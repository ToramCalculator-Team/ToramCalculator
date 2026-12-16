import { ModifierType } from "~/runtime/AttributeContainer/AttributeContainerTypes";
import {
	type CreateExecutionContextOptions,
	createExecutionContext,
	type ExecutionContextWarning,
} from "~/runtime/BehaviorTree/ExecutionContext";
import type { MemberRuntime } from "../types";
import type { EffectBtManagerEnv } from "./types";

export type BtRuntimeFactoryWarning = ExecutionContextWarning;

export type CreateBtRuntimeOptions<TContext extends MemberRuntime> = {
	runtime: TContext;
	env: EffectBtManagerEnv;
	btBindings?: Record<string, unknown>;
	agent?: string;
	onWarning?: (warning: BtRuntimeFactoryWarning) => void;
};

export type CreateBtRuntimeResult<TContext extends MemberRuntime> = {
	context: TContext & Record<string, unknown>;
	warnings: BtRuntimeFactoryWarning[];
};

/** 编辑器预览使用的兼容入口；上下文合并规则由 BehaviorTree ExecutionContext 统一提供。 */
export function createBtRuntime<TContext extends MemberRuntime>(
	options: CreateBtRuntimeOptions<TContext>,
): CreateBtRuntimeResult<TContext> {
	const { runtime, env, btBindings, agent, onWarning } = options;
	const executionOptions: CreateExecutionContextOptions = {
		baseContext: runtime,
		memberName: runtime.name,
		bindings: btBindings,
		agent,
		agentOwner: env,
		agentGlobals: { ModifierType },
		onWarning,
	};
	return createExecutionContext(executionOptions) as CreateBtRuntimeResult<TContext>;
}
