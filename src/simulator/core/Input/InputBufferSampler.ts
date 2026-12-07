import type { GameInputBatch, GameInputModule } from "../../GameSystem/GameInputModule";
import type { TimedCommand } from "../../Scheme/Scheme";
import { createInputBufferReader, type InputBufferReader } from "../GameInputController/InputBuffer";

/** 周期采集器的构造配置。 */
export interface PeriodicInputSamplerOptions {
	/** 输入控制器创建的输入缓冲。 */
	readonly buffer: SharedArrayBuffer;
	/** 采样周期，单位毫秒。 */
	readonly samplePeriodMs: number;
	/** 输入录制：采集器把采到的每项输入连同采样时刻追加到这里。 */
	readonly recording: TimedCommand[];
}

/** 没有输入的一批。 */
const EMPTY_BATCH: GameInputBatch = { state: undefined, commands: [] };

/**
 * 周期采集器：读取实时输入的输入模块。
 *
 * 每个采样时刻读取一次输入缓冲，读到的输入作为这一时刻的一批交给全部游戏系统，并记入输入录制。
 *
 * 设计见 [PeriodicInputSampler.md](./PeriodicInputSampler.md)。
 */
export class PeriodicInputSampler implements GameInputModule {
	private readonly reader: InputBufferReader;

	private readonly samplePeriodMs: number;

	private readonly recording: TimedCommand[];

	/** 已采样的批次数：序号小于它的批次内容已经确定。 */
	private sampledCount = 0;

	/** 采到输入的批次，按序号保存；其余已采样的批次没有输入。 */
	private readonly sampled = new Map<number, GameInputBatch>();

	/**
	 * @param options 输入缓冲、采样周期与输入录制
	 * @throws 输入缓冲的布局版本与当前实现不一致时抛出错误
	 */
	constructor(options: PeriodicInputSamplerOptions) {
		this.reader = createInputBufferReader(options.buffer);
		this.samplePeriodMs = options.samplePeriodMs;
		this.recording = options.recording;
	}

	timeMsOf(index: number): number {
		return index * this.samplePeriodMs;
	}

	read(index: number): GameInputBatch {
		if (index > this.sampledCount) {
			throw new Error(`周期采集器按序号逐批读取: 已采样 ${this.sampledCount} 批，收到第 ${index} 批的读取。`);
		}
		// 序号小于已采样批次数的批次，已经由先到达这个时刻的游戏系统采到
		if (index === this.sampledCount) {
			this.sample(index);
		}
		return this.sampled.get(index) ?? EMPTY_BATCH;
	}

	/** 读取输入缓冲，把读到的输入确定为这一批的内容并记入输入录制。 */
	private sample(index: number): void {
		const batch = this.reader.read();
		this.sampledCount = index + 1;
		if (batch.state === undefined && batch.commands.length === 0) {
			return;
		}
		const timeMs = this.timeMsOf(index);
		if (batch.state !== undefined) {
			this.recording.push({ timeMs, input: { ...batch.state, kind: "state" } });
		}
		for (const command of batch.commands) {
			this.recording.push({ timeMs, input: { ...command, kind: "command" } });
		}
		this.sampled.set(index, batch);
	}
}
