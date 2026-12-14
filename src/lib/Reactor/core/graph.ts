/**
 * @file A collection of classes for handling graphs.
 * @author Marten Lohstroh <marten@berkeley.edu>
 */

import { Reaction } from "./reaction";
import type { Sortable, Variable } from "./types";
import { Log } from "./util";

/**
 * A generic precedence graph.
 */
export class PrecedenceGraph<T> {
	/**
	 * A map from nodes to the set of their upstream neighbors.
	 */
	protected adjacencyMap = new Map<T, Set<T>>();

	protected downstreamMap = new Map<T, Set<T>>();

	/**
	 * The total number of edges in the graph.
	 */
	protected numberOfEdges = 0;

	/**
	 * Add all the nodes and edges from the given precedence graph to this one.
	 * @param pg A precedence graph
	 */
	addAll(pg: this): void {
		for (const node of pg.getNodes()) this.addNode(node);
		for (const [downstream, upstreams] of pg.adjacencyMap) {
			for (const upstream of upstreams) this.addEdge(upstream, downstream);
		}
	}

	/**
	 * Add the given node to this graph.
	 * @param node
	 */
	addNode(node: T): void {
		if (!this.adjacencyMap.has(node)) {
			this.adjacencyMap.set(node, new Set());
		}
	}

	/**
	 * Return the set of all downstream neighbors of the given node.
	 * @param node The node to retrieve the outgoing nodes of.
	 */
	getDownstreamNeighbors(node: T): Set<T> {
		return new Set(this.downstreamMap.get(node));
	}

	/** 检查一批候选边加入当前无环图后是否成环。 */
	wouldCreateCycle(edges: Array<[T, T]>): boolean {
		const addedDownstream = new Map<T, Set<T>>();
		const additions: Array<[T, T]> = [];
		for (const [upstream, downstream] of edges) {
			if (this.adjacencyMap.get(downstream)?.has(upstream)) continue;
			let targets = addedDownstream.get(upstream);
			if (!targets) {
				targets = new Set();
				addedDownstream.set(upstream, targets);
			}
			if (!targets.has(downstream)) {
				targets.add(downstream);
				additions.push([upstream, downstream]);
			}
		}
		for (const [upstream, downstream] of additions) {
			const pending = [downstream];
			const visited = new Set<T>();
			while (pending.length > 0) {
				const node = pending.pop()!;
				if (node === upstream) return true;
				if (visited.has(node)) continue;
				visited.add(node);
				for (const target of this.downstreamMap.get(node) ?? []) pending.push(target);
				for (const target of addedDownstream.get(node) ?? []) pending.push(target);
			}
		}
		return false;
	}

	/**
	 * Return the set of all upstream neighbors of the given node.
	 * @param node The node to retrieve the incoming nodes of.
	 */
	getUpstreamNeighbors(node: T): Set<T> {
		return this.adjacencyMap.get(node) ?? new Set<T>();
	}

	/**
	 * Return true if the graph has a cycle in it.
	 */
	hasCycle(): boolean {
		const stack: T[] = [];
		const visited = new Set<T>();
		const currentDirectAncestors = new Set<T>();

		// This uses DFS with iteration to check for back edges in the graph.
		// Iteration is used because TS does not have tail recursion.
		// Refer to https://stackoverflow.com/a/56317289
		for (const v of this.getNodes()) {
			if (visited.has(v)) {
				continue;
			}
			stack.push(v);

			while (stack.length !== 0) {
				const top = stack[stack.length - 1];

				if (visited.has(top)) {
					currentDirectAncestors.delete(top);
					stack.pop();
				} else {
					visited.add(top);
					currentDirectAncestors.add(top);
				}

				for (const child of this.getUpstreamNeighbors(top)) {
					if (currentDirectAncestors.has(child)) return true;
					if (!visited.has(child)) stack.push(child);
				}
			}
		}
		return false;
	}

	/**
	 * Remove the given node from the graph.
	 * @param node The node to remove.
	 */
	removeNode(node: T): void {
		const deps: Set<T> | undefined = this.adjacencyMap.get(node);
		if (deps != null) {
			this.numberOfEdges -= deps.size;
			this.adjacencyMap.delete(node);
			for (const upstream of deps) this.downstreamMap.get(upstream)?.delete(node);
			for (const downstream of this.downstreamMap.get(node) ?? []) {
				if (this.adjacencyMap.get(downstream)?.delete(node)) this.numberOfEdges--;
			}
			this.downstreamMap.delete(node);
		}
	}

	/**
	 * Add an edge from an upstream node to a downstream one.
	 * @param upstream The node at which the directed edge starts.
	 * @param downstream The node at which the directed edge ends.
	 */
	addEdge(upstream: T, downstream: T): void {
		const deps = this.adjacencyMap.get(downstream);
		if (deps == null) {
			this.adjacencyMap.set(downstream, new Set([upstream]));
			this.numberOfEdges++;
		} else {
			if (!deps.has(upstream)) {
				deps.add(upstream);
				this.numberOfEdges++;
			}
		}
		let downstreamNodes = this.downstreamMap.get(upstream);
		if (!downstreamNodes) {
			downstreamNodes = new Set();
			this.downstreamMap.set(upstream, downstreamNodes);
		}
		downstreamNodes.add(downstream);
		// Create an entry for `dependsOn` if it doesn't exist.
		// This is so that the keys of the map contain all the
		// nodes in the graph.
		if (!this.adjacencyMap.has(upstream)) {
			this.adjacencyMap.set(upstream, new Set());
		}
	}

	/**
	 * Remove a directed edge from an upstream node to a downstream one.
	 * @param upstream The node at which the directed edge starts.
	 * @param downstream The node at which the directed edge ends.
	 */
	removeEdge(upstream: T, downstream: T): void {
		const deps = this.adjacencyMap.get(downstream);
		if (deps?.delete(upstream)) {
			this.downstreamMap.get(upstream)?.delete(downstream);
			this.numberOfEdges--;
		}
	}

	/**
	 * Return the size of the graph in terms of number of nodes and edges.
	 */
	size(): [number, number] {
		return [this.adjacencyMap.size, this.numberOfEdges];
	}

	/**
	 * Return an iterator over the nodes in the graph.
	 */
	getNodes(): IterableIterator<T> {
		return this.adjacencyMap.keys();
	}

	toString: () => string = () => this.toMermaidString();

	/**
	 * Return a representation that conforms with the syntax of mermaid.js
	 * @param edgesWithIssue An array containing arrays with [origin, effect].
	 * Denotes edges in the graph that causes issues to the execution, will be visualized as `--x` in mermaid.
	 */
	toMermaidString(edgesWithIssue?: Array<[T, T]>): string {
		if (edgesWithIssue == null) edgesWithIssue = [];
		let result = "graph";
		const nodeToNumber = new Map<T, number>();
		const getNodeString = (node: T, def: string): string => {
			if (node == null || node?.toString === Object.prototype.toString) {
				console.error(`Encountered node with no toString() implementation: ${String(node?.constructor)}`);
				return def;
			}
			return node.toString();
		};

		// Build a block here since we only need `counter` temporarily here

		// We use numbers instead of names of reactors directly as node names
		// in mermaid.js because mermaid has strict restrictions regarding
		// what could be used as names of the node.
		{
			let counter = 0;
			for (const v of this.getNodes()) {
				result += `\n${counter}["${getNodeString(v, String(counter))}"]`;
				nodeToNumber.set(v, counter++);
			}
		}
		// This is the effect
		for (const s of this.getNodes()) {
			// This is the origin
			for (const t of this.getUpstreamNeighbors(s)) {
				result += `\n${nodeToNumber.get(t)}`;
				result += edgesWithIssue.some((v) => v[0] === t && v[1] === s) ? " --x " : " --> ";
				result += `${nodeToNumber.get(s)}`;
			}
		}
		return result;
	}

	/**
	 * Return a DOT representation of the graph.
	 */
	toDotString(): string {
		let dot = "";
		const graph = this.adjacencyMap;
		const visited = new Set<T>();

		/**
		 * Store the DOT representation of the given chain, which is really
		 * just a stack of nodes. The top node of the stack (i.e., the first)
		 * element in the chain is given separately.
		 * @param node The node that is currently being visited.
		 * @param chain The current chain that is being built.
		 */
		function printChain(node: T, chain: T[]): void {
			dot += "\n";
			dot += `"${node}"`;
			// TODO (axmmisaka): check if this is equivalent;
			// https://stackoverflow.com/a/47903498
			if (node?.toString === Object.prototype.toString) {
				console.error(`Encountered node with no toString() implementation: ${String(node?.constructor)}`);
			}
			while (chain.length > 0) {
				dot += `->"${chain.pop()}"`;
			}
			dot += ";";
		}

		/**
		 * Recursively build the chains that emanate from the given node.
		 * @param node The node that is currently being visited.
		 * @param chain The current chain that is being built.
		 */
		function buildChain(node: T, chain: T[]): void {
			let match = false;
			for (const [v, e] of graph) {
				if (e.has(node)) {
					// Found next link in the chain.
					const deps = graph.get(node);
					if (match || deps == null || deps.size === 0) {
						// Start a new line when this is not the first match,
						// or when the current node is a start node.
						chain = [];
						Log.globalLogger.debug("Starting new chain.");
					}

					// Mark current node as visited.
					visited.add(node);
					// Add this node to the chain.
					chain.push(node);

					if (chain.includes(v)) {
						Log.globalLogger.debug("Cycle detected.");
						printChain(v, chain);
					} else if (visited.has(v)) {
						Log.globalLogger.debug("Overlapping chain detected.");
						printChain(v, chain);
					} else {
						Log.globalLogger.debug("Adding link to the chain.");
						buildChain(v, chain);
					}
					// Indicate that a match has been found.
					match = true;
				}
			}
			if (!match) {
				Log.globalLogger.debug("End of chain.");
				printChain(node, chain);
			}
		}

		const start: T[] = [];
		// Build a start set of node without dependencies.
		for (const [v, e] of this.adjacencyMap) {
			if (e == null || e.size === 0) {
				start.push(v);
			}
		}

		// Build the chains.
		for (const s of start) {
			buildChain(s, []);
		}

		return `digraph G {${dot}\n}`;
	}

	/**
	 * Return the nodes in the graph that have no upstream neighbors.
	 */
	public getSourceNodes(): Set<T> {
		const roots = new Set<T>();
		/* Populate start set */
		for (const [v, e] of this.adjacencyMap) {
			if (e == null || e.size === 0) {
				roots.add(v);
			}
		}
		return roots;
	}

	/**
	 * Return the nodes in the graph that have no downstream neighbors.
	 */
	public getSinkNodes(): Set<T> {
		const leafs = new Set<T>(this.getNodes());
		for (const node of this.getNodes()) {
			for (const dep of this.getUpstreamNeighbors(node)) {
				leafs.delete(dep);
			}
		}
		return leafs;
	}
}

/**
 * A precedence graph with nodes that are sortable by assigning a numeric priority.
 */
export class SortablePrecedenceGraph<T extends Sortable<number>> extends PrecedenceGraph<T> {
	/**
	 * Create a sortable precedence graph. If a type and precedence graph are given,
	 * then remove all nodes that are not of the given type in a way the preserves
	 * the original lineage.
	 * @param type A type that extends T.
	 * @param pg A precedence graph.
	 */
	constructor(type?: new (...args: never[]) => T, pg?: PrecedenceGraph<unknown>) {
		super();

		if (pg == null || type == null) return;

		// 从每个反应沿端口追溯到最近的上游反应，包含没有源节点的环形分量。
		for (const node of pg.getNodes()) {
			if (!(node instanceof type)) continue;
			this.addNode(node);
			const pending = new Set(pg.getUpstreamNeighbors(node));
			for (const source of pending) {
				if (source instanceof type) {
					this.addEdge(source, node);
				} else {
					for (const upstream of pg.getUpstreamNeighbors(source)) pending.add(upstream);
				}
			}
		}
	}

	/**
	 * Assign priorities to the nodes of the graph such that any two nodes of
	 * which one has precedence over the other, the priority of the one node is
	 * lower than the other.
	 *
	 * @param destructive Destroy the graph structure if true, leave it in tact by
	 * working on a copy if false (the default).
	 * @param spacing The minimum spacing between the priorities of two nodes that
	 * are in a precedence relationship. The default is 100.
	 * @returns True if priorities were assigned successfully, false if the graph
	 * has one or more cycles.
	 */
	updatePriorities(destructive = false, spacing = 100): boolean {
		// Kahn 排序。一次建立反向索引，每条边只在其上游出队时处理一次。
		const order: T[] = [];
		const remaining = new Map<T, number>();
		const downstream = new Map<T, T[]>();
		for (const [node, sources] of this.adjacencyMap) {
			if (sources.size === 0) order.push(node);
			remaining.set(node, sources.size);
			for (const source of sources) {
				const targets = downstream.get(source);
				if (targets) targets.push(node);
				else downstream.set(source, [node]);
			}
		}
		for (const source of order) {
			for (const target of downstream.get(source) ?? []) {
				const count = (remaining.get(target) ?? 0) - 1;
				remaining.set(target, count);
				if (count === 0) order.push(target);
			}
		}
		if (order.length !== this.adjacencyMap.size) return false;
		for (const [index, node] of order.entries()) node.setPriority(index * spacing);
		if (destructive) {
			this.adjacencyMap.clear();
			this.downstreamMap.clear();
			this.numberOfEdges = 0;
		}
		return true;
	}
}

/**
 * A sortable precedence graph for reactions.
 */
export class ReactionGraph extends SortablePrecedenceGraph<Reaction<Variable[]>> {
	constructor(pg?: PrecedenceGraph<unknown>) {
		super(Reaction<Variable[]>, pg);
	}
}
