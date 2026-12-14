import { describe, expect, it } from "vitest";
import { BehaviourTree, State } from "../../index";

describe("repeat", () => {
	it("循环体同步完成时，一次更新内完成全部迭代", () => {
		let calls = 0;
		const tree = new BehaviourTree("root { repeat [3] { action [count] } }", {
			count: () => {
				calls += 1;
				return State.SUCCEEDED;
			},
		});

		tree.step();

		expect(calls).toBe(3);
		expect(tree.getState()).toBe(State.SUCCEEDED);
	});

	it("循环体内的 wait 给出迭代间隔", () => {
		let currentTimeMs = 0;
		const calls: number[] = [];
		const tree = new BehaviourTree(
			"root { repeat [3] { sequence { action [mark] wait [100] } } }",
			{
				mark: () => {
					calls.push(currentTimeMs);
					return State.SUCCEEDED;
				},
			},
			{ getCurrentTimeMs: () => currentTimeMs },
		);

		for (const timeMs of [0, 100, 200, 300]) {
			currentTimeMs = timeMs;
			tree.step();
		}

		expect(calls).toEqual([0, 100, 200]);
		expect(tree.getState()).toBe(State.SUCCEEDED);
	});

	it("子节点失败时结束迭代并失败", () => {
		let calls = 0;
		const tree = new BehaviourTree("root { repeat [3] { action [failOnSecond] } }", {
			failOnSecond: () => {
				calls += 1;
				return calls === 2 ? State.FAILED : State.SUCCEEDED;
			},
		});

		tree.step();

		expect(calls).toBe(2);
		expect(tree.getState()).toBe(State.FAILED);
	});

	it("守卫在每次迭代前求值，不满足时结束循环", () => {
		let calls = 0;
		const tree = new BehaviourTree("root { repeat while(hasWork) { action [work] } }", {
			hasWork: () => calls < 4,
			work: () => {
				calls += 1;
				return State.SUCCEEDED;
			},
		});

		tree.step();

		expect(calls).toBe(4);
		expect(tree.getState()).toBe(State.FAILED);
	});

	it("无限重复的循环体同步完成时抛错", () => {
		const tree = new BehaviourTree("root { repeat { action [done] } }", {
			done: () => State.SUCCEEDED,
		});

		expect(() => tree.step()).toThrow(/repeat 节点在一次更新内迭代超过/);
	});
});
