import type { EventBus } from "~/runtime/Event/EventBus";
import type { GameTime } from "~/simulator/GameSystem/GameSystem";
import type {
	EventObserverDeclaration,
	GameObserver,
} from "~/simulator/InteractiveSimulation/GameSystemHost/GameSystemHost";

/** 事件采集器读取的游戏系统能力。 */
export interface EventSource {
	/**
	 * 按所有权路径取得对应反应器的事件总线。
	 *
	 * @param path 所有权路径，例如 `campA.team[1].player[1]`
	 * @throws 路径没有对应的反应器时抛出错误
	 */
	getEventBus(path: string): EventBus;

	/** 正在执行或刚完成的工作的时刻；事件发布时即事件发生的时刻。 */
	getLastWorkTime(): GameTime;

	/** 一个逻辑时刻的工作全部完成后通知。 */
	onAdvance(listener: (time: GameTime) => void): () => void;
}

/** 一条事件记录。 */
export interface EventRecord {
	/** 事件的选择写法：所有权路径加事件名。 */
	readonly name: string;
	/** 事件负载。 */
	readonly payload: unknown;
	/** 发生时的逻辑时刻与同刻序号。 */
	readonly time: GameTime;
}

/*
 * 事件缓冲布局
 *
 * 头部（Int32）：
 *   [0] 已提交的事件总数：采集器写，读取方可见的边界
 *   [1] 已读取的事件总数：读取方写，此前的槽可以复用
 *   [2] 失败标记：容量不足或事件超出槽大小时置 1，此后采集器停止写出
 * 事件槽：容量 × SLOT_BYTES 字节，循环使用；每个槽是 4 字节长度加一条事件记录的 JSON 文本。
 */
const COMMITTED = 0;
const CONSUMED = 1;
const FAILED = 2;
const HEADER_BYTES = 3 * Int32Array.BYTES_PER_ELEMENT;
/** 单个事件槽的大小，单位字节。 */
const SLOT_BYTES = 512;
const SLOT_TEXT_BYTES = SLOT_BYTES - Int32Array.BYTES_PER_ELEMENT;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * 事件采集器：按声明订阅各反应器总线上的事件，按发生顺序写入事件缓冲，在逻辑时刻完成时提交。
 *
 * 选择的写法是所有权路径加事件名，最后一段是事件名：`campA.team[1].player[1].damaged`。
 *
 * 设计见 [EventCollector.md](../simulator/Observer/EventCollector.md)。
 */
// TODO: 游戏包的事件目录就绪后，创建时对照目录校验事件名
// TODO: 起始时刻没有工作边界通知，该时刻发布的事件要到下一个时刻完成时才提交
// TODO: 按需支持一次订阅多个实体的写法（通配或父级路径）
export class EventCollector implements GameObserver {
	readonly output: SharedArrayBuffer;

	private readonly header: Int32Array;

	private readonly view: DataView;

	private readonly cancels: (() => void)[];

	/** 已写入的事件总数；其中超出已提交数的部分尚未对读取方可见。 */
	private written = 0;

	/**
	 * @param source 被观察的游戏系统
	 * @param declaration 订阅的事件与缓冲容量
	 * @throws 选择中的路径没有对应的反应器时抛出错误
	 */
	constructor(
		private readonly source: EventSource,
		private readonly declaration: EventObserverDeclaration,
	) {
		this.output = new SharedArrayBuffer(HEADER_BYTES + declaration.capacity * SLOT_BYTES);
		this.header = new Int32Array(this.output, 0, 3);
		this.view = new DataView(this.output);
		// 先解析全部路径再订阅：路径有误时不留下任何订阅
		const targets = declaration.selection.map((selection) => {
			const separator = selection.lastIndexOf(".");
			if (separator <= 0) {
				throw new Error(`事件选择需要写成"所有权路径.事件名": ${selection}`);
			}
			return {
				selection,
				bus: source.getEventBus(selection.slice(0, separator)),
				name: selection.slice(separator + 1),
			};
		});
		this.cancels = [
			...targets.map(({ selection, bus, name }) =>
				bus.subscribe(name, (event) => this.receive(selection, event.payload)),
			),
			source.onAdvance(() => this.commit()),
		];
	}

	async close(): Promise<void> {
		for (const cancel of this.cancels.splice(0)) {
			cancel();
		}
	}

	/** 接收一条匹配的事件，写入下一个事件槽。 */
	private receive(name: string, payload: unknown): void {
		if (Atomics.load(this.header, FAILED) === 1) {
			return;
		}
		const record: EventRecord = { name, payload, time: this.source.getLastWorkTime() };
		const bytes = encoder.encode(JSON.stringify(record));
		if (bytes.length > SLOT_TEXT_BYTES) {
			this.fail(`事件 ${name} 的记录为 ${bytes.length} 字节，超出事件槽的 ${SLOT_TEXT_BYTES} 字节`);
			return;
		}
		if (this.written - Atomics.load(this.header, CONSUMED) >= this.declaration.capacity) {
			this.fail(`事件缓冲已满，容量 ${this.declaration.capacity} 条`);
			return;
		}
		const slot = HEADER_BYTES + (this.written % this.declaration.capacity) * SLOT_BYTES;
		this.view.setInt32(slot, bytes.length, true);
		new Uint8Array(this.output, slot + Int32Array.BYTES_PER_ELEMENT, bytes.length).set(bytes);
		this.written += 1;
	}

	/** 逻辑时刻完成：本批事件对读取方可见。 */
	private commit(): void {
		Atomics.store(this.header, COMMITTED, this.written);
	}

	/** 停止写出并在缓冲中留下失败标记，读取方读取时得到错误。 */
	private fail(reason: string): void {
		this.commit();
		Atomics.store(this.header, FAILED, 1);
		console.error(`事件采集器停止写出：${reason}。`);
		void this.close();
	}
}

/**
 * 读取事件缓冲中尚未读取的事件，并推进读取位置。
 *
 * 一个事件缓冲只供一个读取方使用。
 *
 * @param output 事件采集器的事件缓冲
 * @returns 按发生顺序排列的事件；没有新事件时为空数组
 * @throws 采集器因容量不足停止写出、且已提交的事件全部读完时抛出错误
 */
export function readEvents(output: SharedArrayBuffer): EventRecord[] {
	const header = new Int32Array(output, 0, 3);
	const view = new DataView(output);
	const capacity = (output.byteLength - HEADER_BYTES) / SLOT_BYTES;
	const committed = Atomics.load(header, COMMITTED);
	const records: EventRecord[] = [];
	for (let index = Atomics.load(header, CONSUMED); index < committed; index++) {
		const slot = HEADER_BYTES + (index % capacity) * SLOT_BYTES;
		const length = view.getInt32(slot, true);
		// slice 复制出非共享字节，解码器只接受非共享内存
		const bytes = new Uint8Array(output, slot + Int32Array.BYTES_PER_ELEMENT, length).slice();
		records.push(JSON.parse(decoder.decode(bytes)) as EventRecord);
	}
	Atomics.store(header, CONSUMED, committed);
	if (records.length === 0 && Atomics.load(header, FAILED) === 1) {
		throw new Error("事件采集器已停止写出：事件缓冲容量不足。");
	}
	return records;
}
