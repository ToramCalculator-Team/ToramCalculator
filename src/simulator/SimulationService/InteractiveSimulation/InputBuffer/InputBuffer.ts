import type { GameInput, GameInputPayload } from "./GameInput";

/*
 * 输入缓冲布局。设计见 [InputBuffer.md](./InputBuffer.md)。
 *
 * 头部（Int32）：
 *   [0] 布局版本号
 *   [1] 状态槽容量，单位字节
 *   [2] 状态版本号：写入期间为奇数，写入完成后为偶数
 *   [3] 状态的字节长度
 *   [4] 命令日志已提交的字节数
 * 状态槽：保存最新一项状态输入负载的 JSON 文本。
 * 命令日志：只追加；每条记录是 4 字节长度加负载的 JSON 文本，按 4 字节对齐。
 */
const LAYOUT_VERSION = 0;
const STATE_CAPACITY = 1;
const STATE_VERSION = 2;
const STATE_LENGTH = 3;
const LOG_COMMITTED = 4;
const HEADER_LENGTH = 5;
const HEADER_BYTES = HEADER_LENGTH * Int32Array.BYTES_PER_ELEMENT;

// TODO: 游戏包声明负载的字段结构后，把 JSON 文本换成定长数字记录
const CURRENT_LAYOUT_VERSION = 1;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function align4(length: number): number {
	return (length + 3) & ~3;
}

/** 输入缓冲的容量。 */
export interface InputBufferCapacity {
	/** 状态槽容量，单位字节：一项状态输入负载的 JSON 文本上限。 */
	readonly stateBytes: number;
	/** 命令日志容量，单位字节。 */
	readonly commandLogBytes: number;
}

/**
 * 按容量创建输入缓冲。
 *
 * @param capacity 状态槽与命令日志的容量
 * @returns 写入了布局信息的输入缓冲
 */
export function createInputBuffer(capacity: InputBufferCapacity): SharedArrayBuffer {
	const stateCapacity = align4(capacity.stateBytes);
	const buffer = new SharedArrayBuffer(HEADER_BYTES + stateCapacity + capacity.commandLogBytes);
	const header = new Int32Array(buffer, 0, HEADER_LENGTH);
	Atomics.store(header, STATE_CAPACITY, stateCapacity);
	Atomics.store(header, LAYOUT_VERSION, CURRENT_LAYOUT_VERSION);
	return buffer;
}

/**
 * 把一项输入写入输入缓冲：状态覆盖状态槽，命令追加到命令日志。
 *
 * @param buffer 输入缓冲
 * @param input 一项输入
 * @throws 输入类型未知、状态超出状态槽容量或命令日志已满时抛出错误
 */
// TODO: 命令日志跨多次运行累计，写满即抛错；启动时清空缓冲，或循环复用已被全部读取方读过的区域
export function writeInput(buffer: SharedArrayBuffer, input: GameInput): void {
	const { kind, ...payload } = input;
	const header = new Int32Array(buffer, 0, HEADER_LENGTH);
	const stateCapacity = Atomics.load(header, STATE_CAPACITY);
	const bytes = encoder.encode(JSON.stringify(payload));

	if (kind === "state") {
		if (bytes.length > stateCapacity) {
			throw new Error(`状态输入超出状态槽容量: ${bytes.length} > ${stateCapacity} 字节。`);
		}
		const version = Atomics.load(header, STATE_VERSION);
		Atomics.store(header, STATE_VERSION, version + 1);
		new Uint8Array(buffer, HEADER_BYTES, stateCapacity).set(bytes);
		Atomics.store(header, STATE_LENGTH, bytes.length);
		Atomics.store(header, STATE_VERSION, version + 2);
		return;
	}

	if (kind === "command") {
		const logStart = HEADER_BYTES + stateCapacity;
		const logCapacity = buffer.byteLength - logStart;
		const committed = Atomics.load(header, LOG_COMMITTED);
		const recordBytes = Int32Array.BYTES_PER_ELEMENT + align4(bytes.length);
		if (committed + recordBytes > logCapacity) {
			throw new Error(`命令日志已满: 容量 ${logCapacity} 字节。`);
		}
		new DataView(buffer).setInt32(logStart + committed, bytes.length, true);
		new Uint8Array(buffer, logStart + committed + Int32Array.BYTES_PER_ELEMENT, bytes.length).set(bytes);
		Atomics.store(header, LOG_COMMITTED, committed + recordBytes);
		return;
	}

	throw new Error(`未知的输入类型: ${String(kind)}`);
}

/** 一次读取得到的输入。 */
export interface GameInputBatch {
	/** 最新的状态；没有新状态时为 undefined。 */
	readonly state: GameInputPayload | undefined;
	/** 命令，按写入顺序排列。 */
	readonly commands: readonly GameInputPayload[];
}

/** 输入缓冲的读取方：维护自己的读取位置，读取不消费缓冲中的数据。 */
export interface InputBufferReader {
	/**
	 * 读取上次读取之后写入的输入。
	 *
	 * @returns 上次读取之后写入的最新状态与命令；命令按写入顺序排列
	 */
	read(): GameInputBatch;
}

/**
 * 创建输入缓冲的读取方。
 *
 * 读取方只读到创建之后写入的输入；同一个缓冲可以同时供多个读取方使用。
 *
 * @param buffer 输入缓冲
 * @returns 从当前写入位置开始读取的读取方
 * @throws 缓冲的布局版本与当前实现不一致时抛出错误
 */
// TODO: 停止期间一直按住的方向不会带入新的一次运行；确定是否需要在启动时由 UI 重新写入
export function createInputBufferReader(buffer: SharedArrayBuffer): InputBufferReader {
	const header = new Int32Array(buffer, 0, HEADER_LENGTH);
	const layoutVersion = Atomics.load(header, LAYOUT_VERSION);
	if (layoutVersion !== CURRENT_LAYOUT_VERSION) {
		throw new Error(`输入缓冲布局版本不符: 缓冲为 ${layoutVersion}，当前实现为 ${CURRENT_LAYOUT_VERSION}。`);
	}
	const logStart = HEADER_BYTES + Atomics.load(header, STATE_CAPACITY);
	const view = new DataView(buffer);
	let stateVersion = Atomics.load(header, STATE_VERSION);
	let logOffset = Atomics.load(header, LOG_COMMITTED);

	function readState(): GameInputPayload | undefined {
		for (;;) {
			const version = Atomics.load(header, STATE_VERSION);
			if (version === stateVersion) {
				return undefined;
			}
			if (version % 2 === 1) {
				continue;
			}
			// slice 复制出非共享字节，解码器只接受非共享内存
			const bytes = new Uint8Array(buffer, HEADER_BYTES, Atomics.load(header, STATE_LENGTH)).slice();
			if (Atomics.load(header, STATE_VERSION) === version) {
				stateVersion = version;
				return JSON.parse(decoder.decode(bytes)) as GameInputPayload;
			}
		}
	}

	function readCommands(): GameInputPayload[] {
		const committed = Atomics.load(header, LOG_COMMITTED);
		const commands: GameInputPayload[] = [];
		while (logOffset < committed) {
			const length = view.getInt32(logStart + logOffset, true);
			const start = logStart + logOffset + Int32Array.BYTES_PER_ELEMENT;
			commands.push(JSON.parse(decoder.decode(new Uint8Array(buffer, start, length).slice())) as GameInputPayload);
			logOffset += Int32Array.BYTES_PER_ELEMENT + align4(length);
		}
		return commands;
	}

	return {
		read: () => ({ state: readState(), commands: readCommands() }),
	};
}
