import { describe, expect, it } from "vitest";
import { ObservableState } from "../GameSystem/ObservableState";
import { createEventMatcher, createStateSelector } from "./Selection";

describe("路径模式", () => {
	it("`*` 匹配一段，`**` 匹配任意多段", () => {
		const select = (patterns: string[], fields: string[]) =>
			createStateSelector(patterns)(Object.fromEntries(fields.map((field) => [field, 0])));

		expect(
			select(["campA.*.*.hp"], ["campA.team[1].player[1].hp", "campA.team[1].hp", "campB.team[1].player[1].hp"]),
		).toEqual(["campA.team[1].player[1].hp"]);

		expect(
			select(["campA.**.hp"], ["campA.hp", "campA.team[1].player[1].summon[2].hp", "campA.team[1].player[1].mp"]),
		).toEqual(["campA.hp", "campA.team[1].player[1].summon[2].hp"]);
	});

	it("写法有误时抛错", () => {
		expect(() => createStateSelector([""])).toThrow("选择的写法有误");
		expect(() => createStateSelector(["a..b"])).toThrow("选择的写法有误");
		expect(() => createEventMatcher(["damaged"])).toThrow("事件选择需要写成");
	});
});

describe("状态选择", () => {
	it("每次按当前的字段集合匹配，路径按模式的声明顺序排列", () => {
		const observables = new ObservableState();
		const select = createStateSelector(["world.time", "**.hp"]);
		expect(select(observables.view)).toEqual([]);

		observables.define("a.hp", () => 1);
		observables.define("world.time", () => 0);
		const removeB = observables.define("b.hp", () => 2);
		expect(select(observables.view)).toEqual(["world.time", "a.hp", "b.hp"]);

		removeB();
		expect(select(observables.view)).toEqual(["world.time", "a.hp"]);
		expect(observables.view["b.hp"]).toBeUndefined();
	});
});

describe("事件选择", () => {
	it("按事件的来源路径加事件名匹配", () => {
		const matches = createEventMatcher(["campA.*.damaged", "**.died"]);
		expect(matches({ source: "campA.player[1]", name: "damaged" })).toBe(true);
		expect(matches({ source: "campB.mob[1]", name: "damaged" })).toBe(false);
		expect(matches({ source: "campB.mob[1]", name: "died" })).toBe(true);
	});
});
