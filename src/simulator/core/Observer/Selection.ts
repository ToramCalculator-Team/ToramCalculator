import type { GameEvent, GameState } from "../GameSystem/GameSystem";

/** 把一个路径模式拆成段。 */
function parsePattern(pattern: string): readonly string[] {
	const segments = pattern.split(".");
	if (segments.some((segment) => segment === "")) {
		throw new Error(`选择的写法有误: "${pattern}"`);
	}
	return segments;
}

/** 从 `patternIndex` 起的模式段是否匹配从 `pathIndex` 起的路径段。 */
function matchSegments(
	pattern: readonly string[],
	path: readonly string[],
	patternIndex: number,
	pathIndex: number,
): boolean {
	if (patternIndex === pattern.length) {
		return pathIndex === path.length;
	}
	const segment = pattern[patternIndex];
	if (segment === "**") {
		return (
			matchSegments(pattern, path, patternIndex + 1, pathIndex) ||
			(pathIndex < path.length && matchSegments(pattern, path, patternIndex, pathIndex + 1))
		);
	}
	return (
		pathIndex < path.length &&
		(segment === "*" || segment === path[pathIndex]) &&
		matchSegments(pattern, path, patternIndex + 1, pathIndex + 1)
	);
}

/**
 * 创建路径匹配函数：`*` 匹配一段，`**` 匹配任意多段，路径匹配任意一个模式即成立。
 *
 * 写法见 [Observer.md](./Observer.md#选择)。
 */
function createPathMatcher(patterns: readonly string[]): (path: string) => boolean {
	const parsed = patterns.map(parsePattern);
	/** 已判断过的路径的匹配结果。 */
	const results = new Map<string, boolean>();
	return (path) => {
		let result = results.get(path);
		if (result === undefined) {
			const segments = path.split(".");
			result = parsed.some((pattern) => matchSegments(pattern, segments, 0, 0));
			results.set(path, result);
		}
		return result;
	};
}

/**
 * 创建状态选择。
 *
 * @param patterns 状态字段的路径模式
 * @returns 给出状态对象中当前匹配到的字段路径的函数，路径按模式的声明顺序排列
 * @throws 模式为空或含空段时抛出错误
 */
export function createStateSelector(patterns: readonly string[]): (state: GameState) => string[] {
	const matchers = patterns.map((pattern) => createPathMatcher([pattern]));
	return (state) => {
		const fields = Object.keys(state);
		const matched = new Set<string>();
		for (const matches of matchers) {
			for (const field of fields) {
				if (matches(field)) {
					matched.add(field);
				}
			}
		}
		return [...matched];
	};
}

/**
 * 创建事件选择：匹配的路径是事件的 `source` 加事件名。
 *
 * @param patterns 事件的路径模式
 * @returns 判断一条事件是否匹配的函数
 * @throws 模式为空、含空段或不足两段时抛出错误
 */
export function createEventMatcher(
	patterns: readonly string[],
): (event: Pick<GameEvent, "source" | "name">) => boolean {
	for (const pattern of patterns) {
		if (!pattern.includes(".")) {
			throw new Error(`事件选择需要写成"所有权路径.事件名": ${pattern}`);
		}
	}
	const matches = createPathMatcher(patterns);
	return (event) => matches(`${event.source}.${event.name}`);
}
