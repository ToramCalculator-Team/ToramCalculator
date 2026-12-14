export type StatusType = string;

// 状态实例
export interface StatusInstance {
	id: string;
	type: StatusType;
	sourceId?: string;
	sourceSkillId?: string;
	appliedAtMs: number;
	resolvedDurationMs?: number;
	expiresAtMs?: number;
	tags?: string[];
}

/**
 * Status 变更事件（供 Member 路由到 ProcBus 派发 `status.entered` / `status.exited`）。
 *
 * reason：
 *   - `entered`：apply 一个新实例
 *   - `expired`：自然到期被 purgeExpired 移除
 *   - `removed`：被 removeById / removeByType 主动移除
 */
export interface StatusChangeEvent {
	kind: "entered" | "exited";
	instance: StatusInstance;
	reason?: "expired" | "removed";
	timeMs: number;
}

export type StatusChangeListener = (event: StatusChangeEvent) => void;

/** StatusInstanceStore 检查点 */
export interface StatusInstanceStoreCheckpoint {
	instances: Array<{
		id: string;
		type: string;
		sourceId?: string;
		sourceSkillId?: string;
		appliedAtMs: number;
		resolvedDurationMs?: number;
		expiresAtMs?: number;
		tags?: string[];
	}>;
}
