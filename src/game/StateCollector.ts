import type { GameState, GameTime } from "~/simulator/GameSystem/GameSystem";
import type {
	GameObserver,
	StateObserverDeclaration,
} from "~/simulator/InteractiveSimulation/GameSystemHost/GameSystemHost";

/** 状态采集器读取的游戏系统能力。 */
export interface StateSource {
	/** 统一状态对象。 */
	readonly state: GameState;

	/** 系统当前所处的时刻：随时钟前进，以下一项工作的时刻为上界。 */
	getCurrentTime(): GameTime;
}

/** 一份样本。 */
export interface StateSample {
	/** 发布号，每写出一份样本递增。 */
	readonly sequence: number;
	/** 采样时的求值时刻。 */
	readonly time: GameTime;
	/** 选中字段的值，顺序与声明的选择一致。 */
	readonly values: readonly unknown[];
}

/*
 * 输出缓冲布局
 *
 * 头部（Int32）：
 *   [0] 版本号：写入期间为奇数，写入完成后为偶数；发布号为版本号的一半
 *   [1] 样本的字节长度
 * 样本槽：SAMPLE_CAPACITY 字节，保存最新一份样本的 JSON 文本。
 */
const VERSION = 0;
const LENGTH = 1;
const HEADER_BYTES = 2 * Int32Array.BYTES_PER_ELEMENT;
/** 样本槽容量，单位字节。 */
const SAMPLE_CAPACITY = 64 * 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * 状态采集器：按声明的采样周期读取选中字段，有变化时把最新样本写入输出缓冲。
 *
 * 设计见 [StateCollector.md](../simulator/Observer/StateCollector.md)。
 */
// TODO: 约定连续字段的分段参数形状，采样时用 getCurrentTime() 对连续量求值；目前所有字段直接取值
// TODO: 多方案对比接入后，样本改为每个方案一行，与 StateCollector.md 的 rows / times 一致
// TODO: 采样定时器改为可注入的真实时间源，测试不再依赖真实等待
export class StateCollector implements GameObserver {
	readonly output = new SharedArrayBuffer(HEADER_BYTES + SAMPLE_CAPACITY);

	private readonly header = new Int32Array(this.output, 0, 2);

	private readonly timer: ReturnType<typeof setInterval>;

	/** 上一份样本中字段值的文本，用于判断是否有变化。 */
	private lastValues: string | undefined;

	/**
	 * @param source 被观察的游戏系统
	 * @param declaration 字段选择与采样周期
	 * @throws 选择了状态对象中不存在的字段时抛出错误
	 */
	constructor(
		private readonly source: StateSource,
		private readonly declaration: StateObserverDeclaration,
	) {
		for (const path of declaration.selection) {
			if (!Object.hasOwn(source.state, path)) {
				throw new Error(`状态对象中没有字段: ${path}`);
			}
		}
		this.sample();
		this.timer = setInterval(() => this.sample(), declaration.samplePeriodMs);
	}

	async close(): Promise<void> {
		clearInterval(this.timer);
	}

	private sample(): void {
		const values = this.declaration.selection.map((path) => this.source.state[path]);
		const valuesText = JSON.stringify(values);
		if (valuesText === this.lastValues) {
			return;
		}
		const version = Atomics.load(this.header, VERSION);
		const sample: StateSample = { sequence: version / 2 + 1, time: this.source.getCurrentTime(), values };
		const bytes = encoder.encode(JSON.stringify(sample));
		if (bytes.length > SAMPLE_CAPACITY) {
			clearInterval(this.timer);
			throw new Error(`样本超出输出缓冲容量: ${bytes.length} > ${SAMPLE_CAPACITY} 字节；采集已停止。`);
		}
		Atomics.store(this.header, VERSION, version + 1);
		new Uint8Array(this.output, HEADER_BYTES, SAMPLE_CAPACITY).set(bytes);
		Atomics.store(this.header, LENGTH, bytes.length);
		Atomics.store(this.header, VERSION, version + 2);
		this.lastValues = valuesText;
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
