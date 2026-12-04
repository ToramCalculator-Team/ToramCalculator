/**
 * UI组件模块
 *
 * 功能：
 * - 按功能区域组织的UI组件
 * - 状态栏、控制面板、成员面板等
 * - 可复用的UI组件
 */

import { type Accessor, createEffect, createSignal, Show } from "solid-js";
import { Button } from "~/components/ui/controls/button";
import { LoadingBar } from "~/components/ui/controls/loadingBar";
import { Select } from "~/components/ui/controls/select";

// ============================== 控制面板组件 ==============================

interface ControlPanelProps {
	engineActor: any; // 状态机 Actor
	onStart: () => void;
	onReset: () => void;
	onPause: () => void;
	onResume: () => void;
	onStep: () => void;
}

/**
 * 控制面板组件 - 模拟器控制按钮
 */
export function ControlPanel(props: ControlPanelProps) {
	// 使用响应式信号来跟踪按钮状态
	const [canStart, setCanStart] = createSignal(false);
	const [canReset, setCanReset] = createSignal(false);
	const [canPause, setCanPause] = createSignal(false);
	const [canResume, setCanResume] = createSignal(false);
	const [canStep, setCanStep] = createSignal(false);

	const updateFromSnapshot = () => {
		const snapshot = props.engineActor.getSnapshot();
		// GameEngineSM 现使用 CMD_* 协议，这里直接用状态匹配来驱动按钮可用性
		setCanStart(snapshot.matches("ready"));
		setCanPause(snapshot.matches("running"));
		setCanResume(snapshot.matches("paused"));
		setCanStep(snapshot.matches("paused"));
		// RESET 在除 idle/initializing 外基本都应该可用（按当前 SM 转移定义）
		setCanReset(!snapshot.matches("idle") && !snapshot.matches("initializing"));
	};

	// 监听状态机变化并更新按钮状态
	createEffect(() => {
		updateFromSnapshot();
	});

	// 订阅状态机变化
	createEffect(() => {
		const subscription = props.engineActor.subscribe(() => {
			updateFromSnapshot();
		});

		return () => subscription.unsubscribe();
	});

	return (
		<div class="ControlPanel flex w-full flex-1 gap-2">
			{/* 启动/暂停/恢复按钮 - 互斥 */}
			<Show when={!canPause() && !canResume()}>
				<Button onClick={props.onStart} disabled={!canStart()} class="w-full">
					启动模拟
				</Button>
			</Show>
			<Show when={canPause()}>
				<Button onClick={props.onPause} class="bg-brand-color-1st w-full">
					暂停
				</Button>
			</Show>
			<Show when={canResume()}>
				<Button onClick={props.onResume} class="w-full">
					恢复
				</Button>
			</Show>

			{/* 重置按钮 - 启动后才可用 */}
			<Button onClick={props.onReset} disabled={!canReset()} class="w-full">
				重置模拟
			</Button>

			{/* 单步按钮 - 仅在暂停状态下可用 */}
			<Button onClick={props.onStep} disabled={!canStep()} class="w-full">
				单步推进
			</Button>
		</div>
	);
}

// ============================== 实体管理组件 ==============================

interface EntitySelectProps {
	entitys: Accessor<GameReactor[]>;
	selectedId: Accessor<string | null>;
	onSelect: (entityId: string) => void;
	placeholder?: string;
}

/**
 * 实体选择组件
 */
export function EntitySelect(props: EntitySelectProps) {
	return (
		<div class="EntitySelect flex w-full flex-1 items-center gap-2">
			<Show
				when={props.entitys().length > 0}
				fallback={
					<div class="bg-area-color flex h-12 w-full items-center justify-center rounded">
						<LoadingBar />
					</div>
				}
			>
				<Select
					value={props.selectedId() || ""}
					setValue={(v) => {
						if (!v && props.entitys().length > 0) return;
						props.onSelect(v);
					}}
					options={[
						...props.entitys().map((entity) => ({
							label: `${entity.name || entity.id} (${entity.type || "unknown"})`,
							value: entity.id,
						})),
					]}
					placeholder={props.placeholder || "请选择成员"}
					optionPosition="top"
				/>
			</Show>
		</div>
	);
}
