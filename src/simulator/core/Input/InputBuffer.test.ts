import { describe, expect, it } from "vitest";
import type { GameInput } from "../../GameSystem/GameInputModule";
import { createInputBuffer, createInputBufferReader, writeInput } from "./InputBuffer";

const capacity = { stateBytes: 64, commandLogBytes: 1024 };

describe("输入缓冲", () => {
	it("状态取最新值，命令逐条读出，各读取方互不影响", () => {
		const buffer = createInputBuffer(capacity);
		const first = createInputBufferReader(buffer);
		const second = createInputBufferReader(buffer);
		expect(first.read()).toEqual({ state: undefined, commands: [] });

		writeInput(buffer, { kind: "state", direction: 0 });
		writeInput(buffer, { kind: "state", direction: 1 });
		writeInput(buffer, { kind: "command", name: "useSkill", args: { skillId: "魔法炮" } });
		writeInput(buffer, { kind: "command", name: "dodge" });

		const expected = {
			state: { direction: 1 },
			commands: [{ name: "useSkill", args: { skillId: "魔法炮" } }, { name: "dodge" }],
		};
		expect(first.read()).toEqual(expected);
		expect(second.read()).toEqual(expected);
		expect(first.read()).toEqual({ state: undefined, commands: [] });
	});

	it("读取方只读到创建之后写入的输入", () => {
		const buffer = createInputBuffer(capacity);
		writeInput(buffer, { kind: "state", direction: 0 });
		writeInput(buffer, { kind: "command", name: "dodge" });
		const reader = createInputBufferReader(buffer);
		expect(reader.read()).toEqual({ state: undefined, commands: [] });

		writeInput(buffer, { kind: "command", name: "guard" });
		expect(reader.read()).toEqual({ state: undefined, commands: [{ name: "guard" }] });
	});

	it("输入类型未知、状态超出状态槽或命令日志已满时抛错", () => {
		const buffer = createInputBuffer({ ...capacity, commandLogBytes: 64 });
		expect(() => writeInput(buffer, { kind: "other" } as unknown as GameInput)).toThrow("未知的输入类型: other");
		expect(() => writeInput(buffer, { kind: "state", text: "x".repeat(64) })).toThrow("状态输入超出状态槽容量");

		writeInput(buffer, { kind: "command", text: "x".repeat(40) });
		expect(() => writeInput(buffer, { kind: "command", text: "x".repeat(40) })).toThrow("命令日志已满");
	});

	it("布局版本不符时读取方创建即抛错", () => {
		expect(() => createInputBufferReader(new SharedArrayBuffer(64))).toThrow("输入缓冲布局版本不符");
	});
});
