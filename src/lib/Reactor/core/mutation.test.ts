import { describe, expect, it } from "vitest";
import { Action } from "./action";
import { PrecedenceGraph, SortablePrecedenceGraph } from "./graph";
import { InPort, OutPort } from "./port";
import { App, Reactor, Timer } from "./reactor";
import { Origin, TimeValue } from "./time";

// 同步驱动逻辑时间，保留 App 的事件队列、调度与启动流程。
class TestApp extends App {
	readonly tags: number[] = [];

	constructor() {
		super(undefined, false, true);
	}

	run() {
		this._start();
		for (let i = 0; i < 25; i++) {
			const before = this.util.getCurrentTag();
			this._next();
			if (this.util.getCurrentTag().isSimultaneousWith(before)) return;
		}
		throw new Error("存在未清理的周期事件");
	}

	protected override _iterationComplete() {
		this.tags.push(this.util.getElapsedLogicalTime().toMilliseconds());
	}

	protected override _setAlarmOrYield() {}
	protected override _onEventQueueEmpty() {}
}

class Source extends Reactor {
	readonly out = new OutPort<number>(this);
	constructor(parent: Reactor, time = 10) {
		super(parent);
		const timer = new Timer(this, TimeValue.msec(time), 0);
		this.addReaction([timer], [this.writable(this.out)], (out) => {
			out.set(1);
		});
	}
}

class Relay extends Reactor {
	readonly input = new InPort<number>(this);
	readonly out = new OutPort<number>(this);
	constructor(parent: Reactor) {
		super(parent);
		this.addReaction([this.input], [this.input, this.writable(this.out)], (input, out) => {
			out.set((input.get() ?? 0) + 1);
		});
	}
}

class Sink extends Reactor {
	readonly a = new InPort<number>(this);
	readonly b = new InPort<number>(this);
	constructor(parent: Reactor, trace: unknown[]) {
		super(parent);
		this.addReaction([this.a, this.b], [this.a, this.b], (a, b) => {
			trace.push([a.get(), b.get()]);
		});
	}
}

describe("单机 Reactor 动态拓扑", () => {
	it("召唤请求跨一个微步，入场和全队增益在同一 tag 完成", () => {
		const received: string[] = [];
		class Ally extends Reactor {
			readonly ready = new OutPort<string>(this);
			readonly buff = new InPort<readonly string[]>(this);
			constructor(parent: Reactor, name: string) {
				super(parent);
				this.addReaction([this.startup], [this.writable(this.ready)], (ready) => {
					ready.set(name);
				});
				this.addReaction([this.buff], [this.buff], function (buff) {
					if (buff.get()?.includes(name)) received.push(name);
					expect(this.util.getCurrentTag().microstep).toBe(1);
				});
			}
		}
		class Caster extends Reactor {
			readonly summon = new OutPort<string>(this);
			readonly ready = new InPort<string>(this);
			readonly buff = new OutPort<readonly string[]>(this);
			constructor(parent: Reactor) {
				super(parent);
				this.addReaction([this.startup], [this.writable(this.summon)], (summon) => {
					summon.set("A");
				});
				this.addReaction([this.ready], [this.ready, this.writable(this.buff)], (ready, buff) => {
					const member = ready.get();
					if (member) buff.set(["B", member]);
				});
			}
		}
		class World extends TestApp {
			constructor() {
				super();
				const caster = new Caster(this);
				const spawn = new Action<string>(this, Origin.logical);
				this._connect(caster.buff, new Ally(this, "B").buff);
				this.addReaction([caster.summon], [caster.summon, this.schedulable(spawn)], (request, create) => {
					const name = request.get();
					if (name) create.schedule(0, name);
				});
				this.addMutation(
					[spawn],
					[spawn, caster.ready.asConnectable(), caster.buff.asConnectable()],
					function (event, ready, buff) {
						const name = event.get();
						if (!name) return;
						const ally = new Ally(this.getReactor(), name);
						this.connect(ally.ready.asConnectable(), ready);
						this.connect(buff, ally.buff.asConnectable());
					},
				);
			}
		}
		const app = new World();
		app.run();
		expect(app.tags).toEqual([0]);
		expect(received.sort()).toEqual(["A", "B"]);
	});

	it("动态创建的汇合反应只执行一次，读取所有上游的最终值", () => {
		const trace: unknown[] = [];
		class Network extends TestApp {
			constructor() {
				super();
				const source = new Source(this);
				const relay = new Relay(this);
				this._connect(source.out, relay.input);
				this.addMutation([this.startup], [source.out.asConnectable(), relay.out.asConnectable()], function (a, b) {
					const sink = new Sink(this.getReactor(), trace);
					this.connect(a, sink.a.asConnectable());
					this.connect(b, sink.b.asConnectable());
				});
			}
		}
		new Network().run();
		expect(trace).toEqual([[1, 2]]);
	});

	it("重新排列本 tag 已就绪的反应，保留新接线引入的先后关系", () => {
		const trace: unknown[] = [];
		class Network extends TestApp {
			constructor() {
				super();
				class Reader extends Reactor {
					readonly input = new InPort<number>(this);
					constructor(parent: Reactor) {
						super(parent);
						this.addReaction([this.startup, this.input], [this.input], (input) => {
							trace.push(input.get());
						});
					}
				}
				const reader = new Reader(this);
				const source = new Source(this, 0);
				this.addMutation(
					[this.startup],
					[source.out.asConnectable(), reader.input.asConnectable()],
					function (src, dst) {
						this.connect(src, dst);
					},
				);
			}
		}
		new Network().run();
		expect(trace).toEqual([1]);
	});

	it("由父级输入触发创建，新成员在同一 tag 启动并收到当前输入", () => {
		const trace: unknown[] = [];
		class Group extends Reactor {
			readonly input = new InPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				const input = this.input;
				this.addMutation([input], [input], function () {
					const sink = new Sink(this.getReactor(), trace);
					this.connect(input.asConnectable(), sink.a.asConnectable());
					this.connect(input.asConnectable(), sink.b.asConnectable());
				});
			}
		}
		class Network extends TestApp {
			constructor() {
				super();
				this._connect(new Source(this).out, new Group(this).input);
			}
		}
		const app = new Network();
		app.run();
		expect(app.tags).toEqual([10]);
		expect(trace).toEqual([[1, 1]]);
	});

	it("同一 tag 改接输入时撤回旧目标的触发，保留其他触发源", () => {
		const trace: unknown[] = [];
		class Group extends Reactor {
			readonly input = new InPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				const input = this.input;
				const original = new Sink(this, trace);
				const shared = new Sink(this, trace);
				const next = new Sink(this, trace);
				this._connect(input, original.a);
				this._connect(input, shared.a);
				this._connect(input, shared.b);
				this.addMutation(
					[input],
					[original.a.asConnectable(), shared.a.asConnectable(), next.a.asConnectable()],
					function (old, other, target) {
						this.disconnect(input, old.getPort());
						this.disconnect(input, other.getPort());
						this.connect(input.asConnectable(), target);
					},
				);
			}
		}
		class Network extends TestApp {
			constructor() {
				super();
				this._connect(new Source(this).out, new Group(this).input);
			}
		}
		new Network().run();
		expect(trace).toHaveLength(2);
		expect(trace).toEqual(
			expect.arrayContaining([
				[undefined, 1],
				[1, undefined],
			]),
		);
	});

	it("同一 tag 换接到另一当前输入后只观察新来源", () => {
		const trace: unknown[] = [];
		class TimedSource extends Reactor {
			readonly out = new OutPort<number>(this);
			constructor(parent: Reactor, value: number) {
				super(parent);
				const timer = new Timer(this, TimeValue.msec(10), 0);
				this.addReaction([timer], [this.writable(this.out)], (out) => {
					out.set(value);
				});
			}
		}
		class Group extends Reactor {
			readonly first = new InPort<number>(this);
			readonly second = new InPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				const first = this.first;
				const second = this.second;
				const sink = new Sink(this, trace);
				this._connect(first, sink.a);
				this.addMutation([first, second], [sink.a.asConnectable()], function () {
					if (first.get() !== undefined && second.get() !== undefined) {
						this.disconnect(first, sink.a);
						this.connect(second.asConnectable(), sink.a.asConnectable());
					}
				});
			}
		}
		class Network extends TestApp {
			constructor() {
				super();
				const group = new Group(this);
				this._connect(new TimedSource(this, 11).out, group.first);
				this._connect(new TimedSource(this, 22).out, group.second);
			}
		}
		new Network().run();
		expect(trace).toEqual([[22, undefined]]);
	});

	it("允许新实例在构造时接线，拒绝为既有容器增加跨层即时依赖", () => {
		const trace: unknown[] = [];
		class Composite extends Reactor {
			readonly input = new InPort<number>(this);
			readonly out = new OutPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				const relay = new Relay(this);
				this._connect(this.input, relay.input);
				this._connect(relay.out, this.out);
			}
		}
		class Group extends Reactor {
			readonly input = new InPort<number>(this);
			readonly out = new OutPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				const { input, out } = this;
				const fallback = new Source(this);
				this.addMutation(
					[this.startup],
					[input.asConnectable(), out.asConnectable(), fallback.out.asConnectable()],
					function (src, dst, backup) {
						const child = new Composite(this.getReactor());
						this.connect(src, child.input.asConnectable());
						expect(() => this.connect(child.out.asConnectable(), dst)).toThrow(/direct feed through/);
						this.connect(backup, dst);
					},
				);
			}
		}
		class Network extends TestApp {
			constructor() {
				super();
				const group = new Group(this);
				this._connect(new Source(this).out, group.input);
				this._connect(group.out, new Sink(this, trace).a);
			}
		}
		new Network().run();
		expect(trace).toEqual([[1, undefined]]);
	});

	it("增量环检测覆盖批量边，反向邻接在复制和删除后保持一致", () => {
		const graph = new PrecedenceGraph<number>();
		graph.addEdge(0, 1);
		graph.addEdge(1, 2);
		const candidates: Array<[number, number]> = [
			[2, 3],
			[3, 4],
			[4, 1],
		];
		expect(graph.wouldCreateCycle(candidates)).toBe(true);
		expect(
			graph.wouldCreateCycle([
				[2, 3],
				[4, 5],
			]),
		).toBe(false);

		const copy = new PrecedenceGraph<number>();
		copy.addAll(graph);
		expect([...copy.getDownstreamNeighbors(1)]).toEqual([2]);
		copy.removeEdge(1, 2);
		expect([...copy.getDownstreamNeighbors(1)]).toEqual([]);
		copy.addEdge(1, 2);
		copy.removeNode(2);
		expect([...copy.getDownstreamNeighbors(1)]).toEqual([]);
		expect(copy.size()).toEqual([2, 1]);
	});

	it("重复和重叠图合并保持节点、边数及双向邻接一致", () => {
		const target = new PrecedenceGraph<number>();
		target.addEdge(0, 1);
		target.addNode(8);
		const source = new PrecedenceGraph<number>();
		source.addEdge(0, 1);
		source.addEdge(1, 2);
		source.addNode(9);

		target.addAll(source);
		target.addAll(source);
		expect(target.size()).toEqual([5, 2]);
		expect([...target.getUpstreamNeighbors(1)]).toEqual([0]);
		expect([...target.getDownstreamNeighbors(0)]).toEqual([1]);
		expect([...target.getDownstreamNeighbors(1)]).toEqual([2]);
		expect([...target.getNodes()]).toEqual([1, 0, 8, 2, 9]);

		class Node {
			priority = -1;
			setPriority(value: number) {
				this.priority = value;
			}
		}
		const sortable = new SortablePrecedenceGraph<Node>();
		const first = new Node();
		const second = new Node();
		sortable.addEdge(first, second);
		expect(sortable.updatePriorities(true)).toBe(true);
		expect(sortable.size()).toEqual([0, 0]);
		expect([...sortable.getDownstreamNeighbors(first)]).toEqual([]);
	});

	it("增量环检测处理自环、已有边和重复候选边而不修改基础图", () => {
		const graph = new PrecedenceGraph<number>();
		graph.addEdge(0, 1);
		expect(graph.wouldCreateCycle([[2, 2]])).toBe(true);
		expect(
			graph.wouldCreateCycle([
				[0, 1],
				[0, 1],
			]),
		).toBe(false);
		expect(
			graph.wouldCreateCycle([
				[1, 2],
				[1, 2],
			]),
		).toBe(false);
		expect(graph.size()).toEqual([2, 1]);
		expect([...graph.getDownstreamNeighbors(1)]).toEqual([]);
	});

	it("增量环检测与完整拓扑检查对小型候选图结果一致", () => {
		for (let seed = 1; seed <= 40; seed++) {
			let state = seed;
			const random = () => {
				state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
				return state / 0x100000000;
			};
			const graph = new PrecedenceGraph<number>();
			const size = 2 + Math.floor(random() * 7);
			for (let from = 0; from < size; from++) {
				for (let to = from + 1; to < size; to++) {
					if (random() < 0.3) graph.addEdge(from, to);
				}
			}
			const candidates: Array<[number, number]> = [];
			for (let i = 0; i < 5; i++) {
				candidates.push([Math.floor(random() * size), Math.floor(random() * size)]);
			}
			const downstream = new Map<number, Set<number>>();
			const indegree = new Map<number, number>();
			for (const node of graph.getNodes()) indegree.set(node, graph.getUpstreamNeighbors(node).size);
			for (const node of graph.getNodes()) {
				for (const source of graph.getUpstreamNeighbors(node)) {
					if (!downstream.has(source)) downstream.set(source, new Set());
					downstream.get(source)?.add(node);
				}
			}
			for (const [from, to] of candidates) {
				if (!indegree.has(from)) indegree.set(from, 0);
				if (!indegree.has(to)) indegree.set(to, 0);
				if (!downstream.has(from)) downstream.set(from, new Set());
				const targets = downstream.get(from)!;
				if (!targets.has(to)) {
					targets.add(to);
					indegree.set(to, indegree.get(to)! + 1);
				}
			}
			const ready = [...indegree].filter(([, count]) => count === 0).map(([node]) => node);
			for (let index = 0; index < ready.length; index++) {
				for (const target of downstream.get(ready[index]!) ?? []) {
					const count = indegree.get(target)! - 1;
					indegree.set(target, count);
					if (count === 0) ready.push(target);
				}
			}
			expect(graph.wouldCreateCycle(candidates)).toBe(ready.length !== indegree.size);
		}
	});

	it("压缩端口依赖时保留无源环，排序失败时保留原优先级", () => {
		class Node {
			priority = -1;
			setPriority(value: number) {
				this.priority = value;
			}
		}
		const graph = new PrecedenceGraph<unknown>();
		const root = new Node();
		const a = new Node();
		const b = new Node();
		graph.addNode(root);
		graph.addEdge(a, "port");
		graph.addEdge("port", b);
		graph.addEdge(b, a);
		expect(new SortablePrecedenceGraph(Node, graph).updatePriorities()).toBe(false);
		expect(root.priority).toBe(-1);
	});

	it("拒绝同一 tag 的因果环，之前的合法连接仍然可用", () => {
		const trace: unknown[] = [];
		class Network extends TestApp {
			constructor() {
				super();
				const a = new Relay(this);
				const b = new Relay(this);
				const source = new Source(this);
				const sink = new Sink(this, trace);
				this._connect(a.out, b.input);
				this._connect(b.out, sink.a);
				this.addMutation(
					[this.startup],
					[b.out.asConnectable(), a.input.asConnectable(), source.out.asConnectable()],
					function (feedback, dst, src) {
						expect(() => this.connect(feedback, dst)).toThrow(/cycle/);
						this.connect(src, dst);
					},
				);
			}
		}
		new Network().run();
		expect(trace).toEqual([[3, undefined]]);
	});

	it("嵌套容器拒绝动态反馈环，并保留外部输入", () => {
		const trace: unknown[] = [];
		class Group extends Reactor {
			readonly input = new InPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				const a = new Relay(this);
				const b = new Relay(this);
				this._connect(a.out, b.input);
				this._connect(b.out, new Sink(this, trace).a);
				this.addMutation(
					[this.startup],
					[b.out.asConnectable(), a.input.asConnectable(), this.input.asConnectable()],
					function (feedback, target, input) {
						expect(() => this.connect(feedback, target)).toThrow(/cycle/);
						this.connect(input, target);
					},
				);
			}
		}
		class Network extends TestApp {
			constructor() {
				super();
				const group = new Group(this);
				this._connect(new Source(this).out, group.input);
			}
		}
		new Network().run();
		expect(trace).toEqual([[3, undefined]]);
	});

	it("收集依赖图按深度合并子树，保持局部图与重复收集的结果", () => {
		class Branch extends Reactor {
			readonly input = new InPort<number>(this);
			readonly child: Branch | undefined;
			constructor(parent: Reactor, depth: number) {
				super(parent);
				this.addReaction([this.input], [this.input], () => {});
				if (depth > 0) {
					this.child = new Branch(this, depth - 1);
					this._connect(this.input, this.child.input);
				}
			}
			graph(depth = -1) {
				return this._getPrecedenceGraph(depth);
			}
		}
		const root = new Branch(new TestApp(), 2);
		const local = root.graph(0);
		const immediate = root.graph(1);
		const full = root.graph();
		expect([...local.getNodes()]).not.toContain(root.child?.child?.input);
		expect([...immediate.getNodes()]).toContain(root.child?.child?.input);
		expect(full.size()[0]).toBeGreaterThan(immediate.size()[0]);
		expect(root.graph().size()).toEqual(full.size());
		for (const node of local.getNodes()) {
			expect([...full.getUpstreamNeighbors(node)]).toEqual([...local.getUpstreamNeighbors(node)]);
		}
	});

	it("只允许 Mutation 创建成员和操作声明过的同层接线端口", () => {
		class World extends TestApp {
			constructor() {
				super();
				const a = new Relay(this);
				const b = new Relay(this);
				this.addMutation([this.startup], [a.input.asConnectable(), b.input.asConnectable()], function (src, dst) {
					expect(() => this.connect(src, dst)).toThrow(/scope/);
					expect(() => this.connect(a.out.asConnectable(), dst)).toThrow(/声明/);
				});
				this.addReaction([this.startup], [], () => {
					expect(() => new Relay(this)).toThrow(/Mutation/);
				});
			}
		}
		new World().run();
	});

	it("最后一个父级 Mutation 完成后才执行新子树的 startup，清理顺序从叶到根", () => {
		const trace: string[] = [];
		class Branch extends Reactor {
			constructor(
				parent: Reactor,
				private readonly name: string,
			) {
				super(parent);
				this.addReaction([this.startup], [], () => {
					trace.push(`start ${name}`);
				});
			}
			protected override _unplug() {
				trace.push(`remove ${this.name}`);
				super._unplug();
			}
		}
		class World extends TestApp {
			constructor() {
				super();
				let parent: Branch;
				this.addMutation([this.startup], [], function () {
					parent = new Branch(this.getReactor(), "parent");
					new Branch(parent, "leaf");
				});
				this.addMutation([this.startup], [], () => {
					trace.push("last mutation");
				});
				this.addMutation([new Timer(this, TimeValue.msec(1), 0)], [], function () {
					this.delete(parent);
					this.delete(parent);
				});
			}
		}
		new World().run();
		expect(trace[0]).toBe("last mutation");
		expect(trace.slice(1, 3).sort()).toEqual(["start leaf", "start parent"]);
		expect(trace.slice(3)).toEqual(["remove leaf", "remove parent"]);
	});

	it("同一逻辑 Action 的多次召唤保持调用顺序，不同到期时刻独立排序", () => {
		const trace: unknown[] = [];
		class World extends TestApp {
			constructor() {
				super();
				const spawn = new Action<string>(this, Origin.logical);
				this.addReaction([this.startup], [this.schedulable(spawn)], (create) => {
					create.schedule(TimeValue.msec(5), "later");
					create.schedule(0, "A");
					create.schedule(0, "B");
					create.schedule(TimeValue.msec(5), "last");
				});
				this.addMutation([spawn], [spawn], function (event) {
					trace.push([
						event.get(),
						this.util.getElapsedLogicalTime().toMilliseconds(),
						this.util.getCurrentTag().microstep,
					]);
				});
			}
		}
		new World().run();
		expect(trace).toEqual([
			["A", 0, 1],
			["B", 0, 2],
			["later", 5, 0],
			["last", 5, 1],
		]);
	});

	it("显式最小间隔按 Defer 策略推迟相邻请求", () => {
		class World extends TestApp {
			constructor() {
				super();
				const spawn = new Action<string>(this, Origin.logical, TimeValue.msec(1), TimeValue.msec(3));
				this.addReaction([this.startup], [this.schedulable(spawn)], (create) => {
					create.schedule(0, "A");
					create.schedule(0, "B");
				});
			}
		}
		const app = new World();
		app.run();
		expect(app.tags).toEqual([1, 4]);
	});

	it("初始和动态子树的 startup、零偏移计时器在首次反应中同时可见", () => {
		const trace: unknown[] = [];
		class Child extends Reactor {
			constructor(parent: Reactor) {
				super(parent);
				const timer = new Timer(this, 0, 0);
				this.addReaction([this.startup, timer], [this.startup, timer], function (start, tick) {
					trace.push([this.util.getElapsedLogicalTime().toMilliseconds(), start.isPresent(), tick.isPresent()]);
				});
			}
		}
		class World extends TestApp {
			constructor() {
				super();
				new Child(this);
				this.addMutation([new Timer(this, TimeValue.msec(5), 0)], [], function () {
					new Child(this.getReactor());
				});
			}
		}
		new World().run();
		expect(trace).toEqual([
			[0, true, true],
			[5, true, true],
		]);
	});

	it("同一 tag 对同一输出的多次写入，下游只观察最终值", () => {
		const trace: unknown[] = [];
		class Writer extends Reactor {
			readonly out = new OutPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				for (const value of [1, 2]) {
					this.addReaction([this.startup], [this.writable(this.out)], (out) => {
						out.set(value);
					});
				}
			}
		}
		class Network extends TestApp {
			constructor() {
				super();
				this.addMutation([this.startup], [], function () {
					const writer = new Writer(this.getReactor());
					const sink = new Sink(this.getReactor(), trace);
					this.connect(writer.out.asConnectable(), sink.a.asConnectable());
				});
			}
		}
		new Network().run();
		expect(trace).toEqual([[2, undefined]]);
	});

	it("批量接线先验证整组的占用与因果环，拒绝时保持原有连接", () => {
		const trace: unknown[] = [];
		class Network extends TestApp {
			precedenceGraph() {
				return this._getPrecedenceGraph();
			}
			constructor() {
				super();
				const app = this;
				this.addMutation([this.startup], [], function () {
					const source = new Source(this.getReactor());
					const a = new Relay(this.getReactor());
					const b = new Relay(this.getReactor());
					const sink = new Sink(this.getReactor(), trace);
					const graph = () => app.precedenceGraph();
					const before = graph();
					expect(() => app._connectMulti([a.out, b.out], [sink.a, sink.a], false)).toThrow(/occupied/);
					expect(() => app._connectMulti([a.out, b.out], [b.input, a.input], false)).toThrow(/cycle/);
					expect(graph().size()).toEqual(before.size());
					expect([...graph().getUpstreamNeighbors(b.input)]).not.toContain(a.out);
					expect([...graph().getUpstreamNeighbors(a.input)]).not.toContain(b.out);
					app._connectMulti([source.out, a.out, b.out], [a.input, b.input, sink.a], false);
				});
			}
		}
		new Network().run();
		expect(trace).toEqual([[3, undefined]]);
	});

	it("离场后忽略迟到的回调，拒绝重新接入旧实例的端口", () => {
		class Member extends Reactor {
			readonly input = new InPort<number>(this);
			readonly callback = this.schedulable(new Action<number>(this, Origin.physical));
		}
		class World extends TestApp {
			constructor() {
				super();
				const member = new Member(this);
				const source = new Source(this);
				this.addMutation([this.startup], [], function () {
					this.delete(member);
				});
				this.addMutation(
					[new Timer(this, TimeValue.msec(5), 0)],
					[source.out.asConnectable(), member.input.asConnectable()],
					function (src, dst) {
						member.callback.schedule(TimeValue.msec(20), 1);
						expect(() => this.connect(src, dst)).toThrow(/scope/);
					},
				);
			}
		}
		const app = new World();
		app.run();
		expect(app.tags).toEqual([5, 10]);
	});

	it("删除后清除子树的未来事件和入站连接，保留同 tag 的 shutdown 输出", () => {
		const trace: unknown[] = [];
		class Leaf extends Reactor {
			constructor(parent: Reactor) {
				super(parent);
				const action = new Action<number>(this, Origin.logical);
				const timer = new Timer(this, TimeValue.msec(2), TimeValue.msec(2));
				this.addReaction([this.startup], [this.schedulable(action)], (later) => {
					later.schedule(TimeValue.msec(7), 1);
				});
				this.addReaction([action, timer], [], () => {
					trace.push("tick");
				});
				this.addReaction([this.shutdown], [], () => {
					trace.push("leaf shutdown");
				});
			}
		}
		class Member extends Reactor {
			readonly input = new InPort<number>(this);
			readonly out = new OutPort<number>(this);
			constructor(parent: Reactor) {
				super(parent);
				new Leaf(this);
				this.addReaction([this.input], [], () => {
					trace.push("late input");
				});
				this.addReaction([this.shutdown], [this.writable(this.out)], (out) => {
					trace.push("member shutdown");
					out.set(42);
				});
			}
		}
		class Network extends TestApp {
			constructor() {
				super();
				const member = new Member(this);
				const sink = new Sink(this, trace);
				const source = new Source(this);
				this._connect(source.out, member.input);
				this._connect(member.out, sink.a);
				this.addMutation([new Timer(this, TimeValue.msec(5), 0)], [], function () {
					this.delete(member);
				});
				this.addMutation(
					[new Timer(this, TimeValue.msec(8), 0)],
					[source.out.asConnectable(), sink.a.asConnectable()],
					function (src, dst) {
						this.connect(src, dst);
					},
				);
			}
		}
		const app = new Network();
		app.run();
		expect(app.tags).toEqual([2, 4, 5, 8, 10]);
		expect(trace.slice(0, 2)).toEqual(["tick", "tick"]);
		expect(trace.slice(2, 5)).toEqual(expect.arrayContaining(["member shutdown", "leaf shutdown", [42, undefined]]));
		expect(trace.slice(5)).toEqual([[1, undefined]]);
	});
});
