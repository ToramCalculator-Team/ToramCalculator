import { describe, expect, it } from "vitest";
import { Action } from "~/lib/Reactor/core/action";
import { Timer } from "~/lib/Reactor/core/reactor";
import { Origin, TimeValue } from "~/lib/Reactor/core/time";
import type { GameState } from "./GameSystem";
import { ReactorGameSystem } from "./ReactorGameSystem";

/** 每 10ms 完成一项逻辑工作。 */
class PeriodicSystem extends ReactorGameSystem {
	readonly state: GameState = {};

	private readonly tick = new Timer(this, TimeValue.msec(10), TimeValue.msec(10));

	constructor() {
		super();
		this.addReaction([this.tick], [], function (this) {});
	}
}

/** 100ms 时触发，追加一个微步并调度一个物理动作；500ms 时再触发一次。 */
class MicrostepSystem extends ReactorGameSystem {
	readonly state: GameState = {};

	/** 每次反应执行时的名称、逻辑时刻与读到的物理时刻。 */
	readonly log: { name: string; logicalMs: number; physicalMs: number }[] = [];

	private readonly first = new Timer(this, TimeValue.msec(100), 0);

	private readonly second = new Timer(this, TimeValue.msec(500), 0);

	private readonly follow = new Action<null>(this, Origin.logical);

	private readonly external = new Action<null>(this, Origin.physical);

	constructor() {
		super();
		const log = this.log;
		const record = (name: string, logical: TimeValue, physical: TimeValue): void => {
			log.push({ name, logicalMs: logical.toMilliseconds(), physicalMs: physical.toMilliseconds() });
		};
		this.addReaction(
			[this.first],
			[this.schedulable(this.follow), this.schedulable(this.external)],
			function (this, follow, external) {
				record("first", this.util.getCurrentLogicalTime(), this.util.getCurrentPhysicalTime());
				follow.schedule(0, null);
				external.schedule(0, null);
			},
		);
		this.addReaction([this.follow], [], function (this) {
			record("follow", this.util.getCurrentLogicalTime(), this.util.getCurrentPhysicalTime());
		});
		this.addReaction([this.external], [], function (this) {
			record("external", this.util.getCurrentLogicalTime(), this.util.getCurrentPhysicalTime());
		});
		this.addReaction([this.second], [], function (this) {
			record("second", this.util.getCurrentLogicalTime(), this.util.getCurrentPhysicalTime());
		});
	}
}

describe("ReactorGameSystem", () => {
	it("只处理到截止时刻为止的工作，同一时刻的微步在一次推进内完成", () => {
		const system = new MicrostepSystem();
		const advances: number[] = [];
		system.onAdvance((time) => advances.push(time.timeMs));
		system.initialize();
		expect(advances).toEqual([]);

		system.advance([], 99);
		expect(system.log).toEqual([]);
		expect(advances).toEqual([0]);

		system.advance([], 100);
		expect(system.log.map((entry) => entry.name)).toEqual(["first", "follow", "external"]);
		expect(system.getLastWorkTime()).toEqual({ timeMs: 100, cursor: 1 });
		expect(advances).toEqual([0, 100]);

		system.advance([], 499);
		expect(advances).toEqual([0, 100]);
		system.advance([], 500);
		expect(system.log.map((entry) => entry.name)).toEqual(["first", "follow", "external", "second"]);
		expect(advances).toEqual([0, 100, 500]);
		system.dispose();
	});

	it("物理时间取这次推进的截止时刻，物理动作落在该时刻", () => {
		const system = new MicrostepSystem();
		system.initialize();
		system.advance([], 160);

		expect(system.log).toEqual([
			{ name: "first", logicalMs: 100, physicalMs: 160 },
			{ name: "follow", logicalMs: 100, physicalMs: 160 },
			{ name: "external", logicalMs: 160, physicalMs: 160 },
		]);
		system.dispose();
	});

	it("一次推进跨过多个逻辑时刻时，每个时刻通知一次", () => {
		const system = new PeriodicSystem();
		const advances: number[] = [];
		system.onAdvance((time) => advances.push(time.timeMs));
		system.initialize();
		system.advance([], 35);

		expect(advances).toEqual([0, 10, 20, 30]);
		expect(system.getLastWorkTime().timeMs).toBe(30);
		system.dispose();
	});

	it("省略截止时刻时同步处理到释放为止，逻辑时刻从 0 起算", () => {
		const system = new PeriodicSystem();
		const times: number[] = [];
		system.onAdvance((time) => {
			times.push(time.timeMs);
			if (time.timeMs >= 60_000) {
				system.dispose();
			}
		});
		system.initialize();
		system.advance([]);

		expect(times.slice(0, 3)).toEqual([0, 10, 20]);
		expect(times.at(-1)).toBe(60_000);
		expect(times).toHaveLength(6001);

		// 释放后的推进不做任何事
		system.advance([], 70_000);
		expect(times).toHaveLength(6001);
	});

	it("截止时刻倒退或输入晚于截止时刻时抛错", () => {
		const system = new PeriodicSystem();
		system.initialize();
		system.advance([], 20);
		expect(() => system.advance([], 10)).toThrow("截止时刻需要逐次递增: 10");
		expect(() => system.advance([{ timeMs: 40, input: { kind: "command" } }], 30)).toThrow(
			"输入指令的时刻晚于截止时刻: 40 > 30",
		);
		system.dispose();
	});
});
