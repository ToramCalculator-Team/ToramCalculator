import type { InputSnapshot } from "~/runtime/Reactor/InputSampler";
import type { GameInputReader } from "~/simulator/GameSystem/GameSystem";
import type { GameInputDesign } from "~/simulator/InteractiveSimulation/GameInputController/GameInputController";

/**
 * 方向控制器的连续输入：取最新值。
 *
 * 每份输入都带目标实体；切换控制对象只需要改写 `target`。
 */
export interface ToramInputState {
	/** 接受输入的实体 ID。 */
	// TODO: 改用所有权路径（如 `campA.team[1].player[1]`），与状态字段路径、事件订阅使用同一套寻址
	readonly target: string;
	/** 移动方向：世界水平面上的角度，单位弧度。 */
	readonly direction: number;
	/** 移动强度，范围 0 到 1；0 表示松开方向控制器。 */
	readonly strength: number;
}

/** 离散命令：逐条消费，是否接受由目标实体的状态机决定。 */
export interface ToramInputCommand {
	/** 接受命令的实体 ID。 */
	readonly target: string;
	/** 命令名，例如 `useSkill`。 */
	readonly name: string;
	/** 命令参数，例如 `{ skillId }`。 */
	readonly args?: unknown;
}

/** 输入控制器接收的一项托拉姆输入。 */
export type ToramInput =
	| ({ readonly kind: "state" } & ToramInputState)
	| ({ readonly kind: "command" } & ToramInputCommand);

/** 输入读取端一次读到的快照；尚未写入过连续输入时 `state` 为 null。 */
export type ToramInputSnapshot = InputSnapshot<ToramInputState | null, ToramInputCommand>;

/*
 * 缓冲布局
 *
 * 头部（Int32）：
 *   [0] 连续输入版本号：写入期间为奇数，写入完成后为偶数
 *   [1] 连续输入的字节长度
 *   [2] 命令日志已提交的字节数
 * 连续输入槽：STATE_CAPACITY 字节，保存最新一份连续输入的 JSON 文本。
 * 命令日志：只追加；每条记录是 4 字节长度加 JSON 文本，按 4 字节对齐。
 */
const STATE_VERSION = 0;
const STATE_LENGTH = 1;
const LOG_COMMITTED = 2;
const HEADER_BYTES = 3 * Int32Array.BYTES_PER_ELEMENT;
const STATE_CAPACITY = 256;
const LOG_START = HEADER_BYTES + STATE_CAPACITY;
// TODO: 协议稳定后把 JSON 文本换成定长数字记录
// TODO: 命令日志跨多次运行累计，写满即抛错；启动时清空缓冲，或改为循环复用已被全部读取端读过的区域
/** 命令日志容量，单位字节。 */
const LOG_CAPACITY = 1024 * 1024;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function align4(length: number): number {
	return (length + 3) & ~3;
}

function writeState(buffer: SharedArrayBuffer, state: ToramInputState): void {
	const bytes = encoder.encode(JSON.stringify(state));
	if (bytes.length > STATE_CAPACITY) {
		throw new Error(`连续输入超出槽容量: ${bytes.length} > ${STATE_CAPACITY} 字节。`);
	}
	const header = new Int32Array(buffer, 0, 3);
	const version = Atomics.load(header, STATE_VERSION);
	Atomics.store(header, STATE_VERSION, version + 1);
	new Uint8Array(buffer, HEADER_BYTES, STATE_CAPACITY).set(bytes);
	Atomics.store(header, STATE_LENGTH, bytes.length);
	Atomics.store(header, STATE_VERSION, version + 2);
}

function appendCommand(buffer: SharedArrayBuffer, command: ToramInputCommand): void {
	const bytes = encoder.encode(JSON.stringify(command));
	const header = new Int32Array(buffer, 0, 3);
	const committed = Atomics.load(header, LOG_COMMITTED);
	const recordBytes = Int32Array.BYTES_PER_ELEMENT + align4(bytes.length);
	if (committed + recordBytes > LOG_CAPACITY) {
		throw new Error(`命令日志已满: 容量 ${LOG_CAPACITY} 字节。`);
	}
	new DataView(buffer).setInt32(LOG_START + committed, bytes.length, true);
	new Uint8Array(buffer, LOG_START + committed + Int32Array.BYTES_PER_ELEMENT, bytes.length).set(bytes);
	Atomics.store(header, LOG_COMMITTED, committed + recordBytes);
}

/** 托拉姆的输入布局与写入方式，交给输入控制器使用。 */
export const toramInputDesign: GameInputDesign = {
	createBuffer(): SharedArrayBuffer {
		return new SharedArrayBuffer(LOG_START + LOG_CAPACITY);
	},

	write(buffer: SharedArrayBuffer, input: unknown): void {
		const { kind, ...payload } = input as ToramInput;
		if (kind === "state") {
			writeState(buffer, payload as ToramInputState);
		} else if (kind === "command") {
			appendCommand(buffer, payload as ToramInputCommand);
		} else {
			throw new Error(`未知的输入类型: ${String(kind)}`);
		}
	},
};

/**
 * 创建输入读取端。
 *
 * 读取端只读创建之后写入的输入：游戏系统重新装载时，上一次运行的输入留在缓冲里但不再生效。
 * 每个读取端维护自己的读取位置，读取不消费缓冲中的数据，同一个缓冲可以同时供多个游戏系统读取。
 *
 * @param buffer 输入控制器创建的输入缓冲
 * @returns 每次读取返回最新连续输入与上次读取之后的命令；从未有过输入时返回 null
 */
export function createToramInputReader(buffer: SharedArrayBuffer): GameInputReader {
	const header = new Int32Array(buffer, 0, 3);
	const view = new DataView(buffer);
	// TODO: 停止期间一直按住的方向不会带入新的一次运行；确定是否需要在启动时由 UI 重新写入
	const initialStateVersion = Atomics.load(header, STATE_VERSION);
	let logOffset = Atomics.load(header, LOG_COMMITTED);
	let commandCount = 0;
	let stateVersion = initialStateVersion;
	let state: ToramInputState | null = null;

	function readState(): void {
		for (;;) {
			const version = Atomics.load(header, STATE_VERSION);
			if (version === stateVersion) {
				return;
			}
			if (version % 2 === 1) {
				continue;
			}
			const length = Atomics.load(header, STATE_LENGTH);
			// slice 复制出非共享字节，解码器只接受非共享内存
			const bytes = new Uint8Array(buffer, HEADER_BYTES, length).slice();
			if (Atomics.load(header, STATE_VERSION) === version) {
				state = JSON.parse(decoder.decode(bytes)) as ToramInputState;
				stateVersion = version;
				return;
			}
		}
	}

	function readCommands(): ToramInputCommand[] {
		const committed = Atomics.load(header, LOG_COMMITTED);
		const commands: ToramInputCommand[] = [];
		while (logOffset < committed) {
			const length = view.getInt32(LOG_START + logOffset, true);
			const start = LOG_START + logOffset + Int32Array.BYTES_PER_ELEMENT;
			commands.push(JSON.parse(decoder.decode(new Uint8Array(buffer, start, length).slice())) as ToramInputCommand);
			logOffset += Int32Array.BYTES_PER_ELEMENT + align4(length);
		}
		commandCount += commands.length;
		return commands;
	}

	return {
		read(): ToramInputSnapshot | null {
			readState();
			const commands = readCommands();
			const sequence = stateVersion - initialStateVersion + commandCount;
			return sequence === 0 ? null : { sequence, state, commands };
		},
	};
}
