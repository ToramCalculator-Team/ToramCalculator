/** 循环节点在一次更新内连续迭代的次数上限。 */
export const MAX_ITERATIONS_PER_UPDATE = 10_000;

/**
 * 校验循环节点在一次更新内的迭代次数。
 *
 * 循环体同步完成时，迭代在同一次更新内连续进行；循环体内的 wait 或保持运行的动作让循环在下次更新继续。
 *
 * @param nodeType 节点类型，用于错误信息
 * @param iterations 这次更新内已完成的迭代次数
 * @throws 已完成的迭代次数达到上限时抛出错误
 */
export function assertIterationLimit(nodeType: string, iterations: number): void {
	if (iterations >= MAX_ITERATIONS_PER_UPDATE) {
		throw new Error(
			`${nodeType} 节点在一次更新内迭代超过 ${MAX_ITERATIONS_PER_UPDATE} 次：循环体需要包含 wait 或保持运行的动作`,
		);
	}
}
