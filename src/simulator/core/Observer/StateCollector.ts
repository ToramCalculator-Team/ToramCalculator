import type { ClockPort, GameSystem, GameTime } from "../GameSystem/GameSystem";
import type { GameObserver, StateObserverDeclaration } from "./Observer";

/** 状态采集器读取的游戏系统能力。 */
export type StateSource = Pick<GameSystem, "state" | "getLastWorkTime" | "getNextWorkTime">;

/** 一份样本。 */
export interface StateSample {
	/** 发布号，每写出一份样本递增。 */
	readonly sequence: number;
	/** 每个方案占一行，顺序与启动时的方案列表一致；行内是选中字段的值，顺序与声明的选择一致。 */
	readonly rows: readonly (readonly unknown[])[];
	/** 每行对应的求值时刻。 */
	readonly times: readonly GameTime[];
}

/*
 * 输出缓冲布局
 *
 * 头部（Int32）：
 *   [0] 版本号：写入期间为奇数，写入完成后为偶数；发布号为版本号的一半
 *   [1] 样本的字节长度
 * 样本槽：每个方案 ROW_CAPACITY 字节，保存最新一份样本的 JSON 文本。
 */
const VERSION = 0;
const LENGTH = 1;
const HEADER_BYTES = 2 * Int32Array.BYTES_PER_ELEMENT;
/** 样本槽中每个方案占用的容量，单位字节。 */
const ROW_CAPACITY = 64 * 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * 状态采集器：按声明的采样周期读取全部游戏系统的选中字段，有变化时把最新样本写入输出缓冲。
 *
 * 设计见 [StateCollector.md](./StateCollector.md)。
 */
// TODO: 约定连续字段的分段参数形状，采样时用求值时刻对连续量求值；目前所有字段直接取值
// TODO: 采样定时器改为可注入的真实时间源，测试不再依赖真实等待
export class StateCollector implements GameObserver {
	readonly output: SharedArrayBuffer;

	private readonly header: Int32Array;

	/** 样本槽容量，单位字节。 */
	private readonly capacity: number;

	private readonly timer: ReturnType<typeof setInterval>;

	/** 上一份样本中各行字段值的文本，用于判断是否有变化。 */
	private lastRows: string | undefined;

	/**
	 * @param sources 被观察的游戏系统，每个方案一个，顺序与方案列表一致
	 * @param clock 驱动这些游戏系统的宿主时钟
	 * @param declaration 字段选择与采样周期
	 * @throws 选择了状态对象中不存在的字段时抛出错误
	 */
	constructor(
		private readonly sources: readonly StateSource[],
		private readonly clock: Pick<ClockPort, "nowMs">,
		private readonly declaration: StateObserverDeclaration,
	) {
		for (const source of sources) {
			for (const path of declaration.selection) {
				if (!Object.hasOwn(source.state, path)) {
					throw new Error(`状态对象中没有字段: ${path}`);
				}
			}
		}
		this.capacity = ROW_CAPACITY * sources.length;
		this.output = new SharedArrayBuffer(HEADER_BYTES + this.capacity);
		this.header = new Int32Array(this.output, 0, 2);
		this.sample();
		this.timer = setInterval(() => this.sample(), declaration.samplePeriodMs);
	}

	async close(): Promise<void> {
		clearInterval(this.timer);
	}

	private sample(): void {
		const { selection } = this.declaration;
		const rows = this.sources.map((source) => selection.map((path) => source.state[path]));
		const rowsText = JSON.stringify(rows);
		if (rowsText === this.lastRows) {
			return;
		}
		const version = Atomics.load(this.header, VERSION);
		const times = this.sources.map((source) => this.evaluationTime(source));
		const sample: StateSample = { sequence: version / 2 + 1, rows, times };
		const bytes = encoder.encode(JSON.stringify(sample));
		if (bytes.length > this.capacity) {
			clearInterval(this.timer);
			throw new Error(`样本超出输出缓冲容量: ${bytes.length} > ${this.capacity} 字节；采集已停止。`);
		}
		Atomics.store(this.header, VERSION, version + 1);
		new Uint8Array(this.output, HEADER_BYTES, this.capacity).set(bytes);
		Atomics.store(this.header, LENGTH, bytes.length);
		Atomics.store(this.header, VERSION, version + 2);
		this.lastRows = rowsText;
	}

	/**
	 * 一个游戏系统的求值时刻：时钟当前时刻，以下一项工作的时刻为上界。
	 *
	 * 时钟越过尚未处理的工作时，状态只在下一项工作的时刻之前有效。
	 * 时钟仍停在上一项工作的时刻时，沿用该项工作的同刻序号。
	 */
	private evaluationTime(source: StateSource): GameTime {
		const lastWork = source.getLastWorkTime();
		const nextWork = source.getNextWorkTime();
		const nowMs = this.clock.nowMs();
		const timeMs = nextWork === null ? nowMs : Math.min(nowMs, nextWork.timeMs);
		return timeMs > lastWork.timeMs ? { timeMs, cursor: 0 } : lastWork;
	}
}

/**
 * 读取输出缓冲中的最新样本。
 *
 * @param output 状态采集器的输出缓冲
 * @param lastSequence 上次读到的发布号；没有更新的样本时返回 null
 * @returns 最新样本
 */
export function readStateSample(output: SharedArrayBuffer, lastSequence = 0): StateSample | null {
	const header = new Int32Array(output, 0, 2);
	for (;;) {
		const version = Atomics.load(header, VERSION);
		if (version / 2 === lastSequence) {
			return null;
		}
		if (version % 2 === 1) {
			continue;
		}
		// slice 复制出非共享字节，解码器只接受非共享内存
		const bytes = new Uint8Array(output, HEADER_BYTES, Atomics.load(header, LENGTH)).slice();
		if (Atomics.load(header, VERSION) === version) {
			return JSON.parse(decoder.decode(bytes)) as StateSample;
		}
	}
}
