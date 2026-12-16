export class BehaviorRuntime {
	/**
	 * 创建行为运行时并编译全部行为链定义。
	 * 实现步骤：
	 * 1. 保存演员提供的依赖。
	 * 2. 逐条校验并编译定义。
	 * 3. 订阅定义声明的事件。
	 *
	 * @param definitions 行为链定义清单
	 * @param deps 演员提供的时间、随机源、事件和唤醒调度依赖
	 * @returns 行为运行时
	 */
	constructor(definitions: ReadonlyMap<BehaviorName, BehaviorDefinitionInput>, deps: BehaviorRuntimeDeps) {}

	/**
	 * 动态新增一条行为链。
	 * 实现步骤：
	 * 1. 校验名称未被占用。
	 * 2. 编译定义并写入定义表。
	 * 3. 补充事件订阅。
	 *
	 * @param name 行为链名称
	 * @param definition 行为链定义与事件订阅
	 * @returns 无
	 */
	add(name: BehaviorName, definition: BehaviorDefinitionInput): void;

	/**
	 * 替换已有行为链的定义。
	 * 实现步骤：
	 * 1. 查找当前定义版本。
	 * 2. 编译新版本。
	 * 3. 替换定义并更新事件订阅。
	 *
	 * 活动实例继续使用启动时编译的树，后续启动使用新定义。运行中更新后，
	 * 旧活动实例的检查点需要旧版本定义才能恢复。
	 *
	 * @param name 行为链名称
	 * @param definition 新的行为链定义与事件订阅
	 * @returns 无
	 */
	update(name: BehaviorName, definition: BehaviorDefinitionInput): void;

	/**
	 * 启动一次行为链执行，并在当前逻辑调用内推进一次。
	 * 实现步骤：
	 * 1. 查找定义，确认该名称没有活动实例。
	 * 2. 用演员提供的上下文创建编译后的行为树。
	 * 3. 写入活动表并补充事件订阅。
	 * 4. 推进一次；同步完成时先移除活动实例，再发布完成事件。
	 *
	 * @param name 行为链名称
	 * @param context 演员为本次执行创建的上下文
	 * @returns 无
	 */
	exec(name: BehaviorName, context: BehaviorContext): void;

	/**
	 * 取消指定行为链的活动实例。
	 * 实现步骤：
	 * 1. 查找活动实例，不存在时结束。
	 * 2. 从活动表移除并更新事件订阅。
	 * 3. 发布完成状态 cancelled。
	 *
	 * @param name 行为链名称
	 * @returns 无
	 */
	cancel(name: BehaviorName): void;

	/**
	 * 处理订阅到的演员内部事件；作为监听器注册到 deps.subscribeEvent。
	 * 实现步骤：
	 * 1. 取活动表当前顺序的快照。
	 * 2. 筛选声明了该事件的行为链。
	 * 3. 逐个推进；终态实例先移除再发布完成事件。
	 *
	 * @param event 演员内部事实
	 * @returns 无
	 */
	private handleEvent(event: BehaviorEvent): void;

	/**
	 * 逻辑时刻到达时推进到期行为链。
	 * 实现步骤：
	 * 1. 通过 deps.getCurrentTimeMs 读取当前逻辑时刻。
	 * 2. 对最早等待目标不晚于该时刻的执行推进一次。
	 * 3. 向演员请求下一个最早等待目标。
	 *
	 * 演员在该 tag 处理事件前已经更新当前逻辑时刻。
	 *
	 * @returns 无
	 */
	wake(): void;

	/**
	 * 捕获全部活动执行的名称、定义版本和行为树状态。
	 * 实现步骤：
	 * 1. 遍历活动表。
	 * 2. 保存名称、定义版本和行为树检查点。
	 *
	 * 一次 tag 的全部微步结束后调用。
	 *
	 * @returns 行为运行时检查点
	 */
	captureCheckpoint(): BehaviorRuntimeCheckpoint;

	/**
	 * 从检查点恢复活动执行。
	 * 实现步骤：
	 * 1. 确认当前没有活动实例。
	 * 2. 校验检查点中的定义版本。
	 * 3. 用演员提供的上下文重建行为树并恢复后端状态。
	 * 4. 提交活动表并重建事件订阅。
	 * 5. 返回恢复后的行为链名称。
	 *
	 * 演员启动前调用。唤醒由演员恢复的事件队列负责，运行时不再保存唤醒时刻。
	 *
	 * @param checkpoint 行为运行时检查点
	 * @param contexts 演员为各活动行为链提供的上下文
	 * @returns 恢复后的活动行为链名称
	 */
	restoreCheckpoint(
		checkpoint: BehaviorRuntimeCheckpoint,
		contexts: ReadonlyMap<BehaviorName, BehaviorContext>,
	): readonly BehaviorName[];

	/**
	 * 终止全部活动执行并释放定义与事件订阅。
	 * 实现步骤：
	 * 1. 清空活动表。
	 * 2. 退订事件并清空定义表。
	 *
	 * 演员卸载时调用。
	 *
	 * @returns 无
	 */
	dispose(): void;
}
