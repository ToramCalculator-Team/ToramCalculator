import { describe, expect, it } from "vitest";
import { BehaviourTree, State } from "../../index";

describe("retry", () => {
	it("循环体同步失败时，一次更新内完成全部尝试", () => {
		let calls = 0;
		const tree = new BehaviourTree("root { retry [3] { action [fail] } }", {
			fail: () => {
				calls += 1;
				return State.FAILED;
			},
		});

		tree.step();

		expect(calls).toBe(3);
		expect(tree.getState()).toBe(State.FAILED);
	});

	it("子节点成功时结束尝试并成功", () => {
		let calls = 0;
		const tree = new BehaviourTree("root { retry [3] { action [succeedOnSecond] } }", {
			succeedOnSecond: () => {
				calls += 1;
				return calls === 2 ? State.SUCCEEDED : State.FAILED;
			},
		});

		tree.step();

		expect(calls).toBe(2);
		expect(tree.getState()).toBe(State.SUCCEEDED);
	});

	it("循环体内的 wait 给出尝试间隔", () => {
		let currentTimeMs = 0;
		const calls: number[] = [];
		const tree = new BehaviourTree(
			"root { retry [2] { sequence { wait [100] action [mark] } } }",
			{
				mark: () => {
					calls.push(currentTimeMs);
					return State.FAILED;
				},
			},
			{ getCurrentTimeMs: () => currentTimeMs },
		);

		for (const timeMs of [0, 100, 200]) {
			currentTimeMs = timeMs;
			tree.step();
		}

		expect(calls).toEqual([100, 200]);
		expect(tree.getState()).toBe(State.FAILED);
	});

	it("无限重试的循环体同步失败时抛错", () => {
		const tree = new BehaviourTree("root { retry { action [fail] } }", {
			fail: () => State.FAILED,
		});

		expect(() => tree.step()).toThrow(/retry 节点在一次更新内迭代超过/);
	});
});
