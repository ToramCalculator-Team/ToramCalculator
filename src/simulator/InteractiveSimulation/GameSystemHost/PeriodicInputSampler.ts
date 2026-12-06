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

	/** 最近一次采样的批次序号；尚未采样时为 -1。 */
	private latestIndex = -1;

	/** 最近一次采样读到的一批输入。 */
	private latest: GameInputBatch = { state: undefined, commands: [] };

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
		// 这一批已经由先到达这个时刻的游戏系统采到
		if (index === this.latestIndex) {
			return this.latest;
		}
		if (index !== this.latestIndex + 1) {
			throw new Error(`周期采集器按序号逐批读取: 最近采到第 ${this.latestIndex} 批，收到第 ${index} 批的读取。`);
		}
		const batch = this.reader.read();
		const timeMs = this.timeMsOf(index);
		if (batch.state !== undefined) {
			this.recording.push({ timeMs, input: { ...batch.state, kind: "state" } });
		}
		for (const command of batch.commands) {
			this.recording.push({ timeMs, input: { ...command, kind: "command" } });
		}
		this.latestIndex = index;
		this.latest = batch;
		return batch;
	}
}
