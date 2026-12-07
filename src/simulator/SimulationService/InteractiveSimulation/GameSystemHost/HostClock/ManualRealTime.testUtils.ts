import type { RealTimeSource } from "./HostClock";

/** 手动真实时间源：时间只在 `advanceTo` 时逐毫秒前进，到期的定时器与立即任务随之执行。 */
export class ManualRealTime implements RealTimeSource {
	private now = 0;

	private nextId = 1;

	private readonly timers = new Map<number, { dueMs: number; callback: () => void }>();

	private readonly immediates = new Map<number, () => void>();

	nowMs(): number {
		return this.now;
	}

	setTimeout(delayMs: number, callback: () => void): unknown {
		const id = this.nextId++;
		this.timers.set(id, { dueMs: this.now + delayMs, callback });
		return id;
	}

	clearTimeout(handle: unknown): void {
		this.timers.delete(handle as number);
	}

	scheduleImmediate(callback: () => void): unknown {
		const id = this.nextId++;
		this.immediates.set(id, callback);
		return id;
	}

	cancelImmediate(handle: unknown): void {
		this.immediates.delete(handle as number);
	}

	/** 把真实时间逐毫秒推进到指定时刻。 */
	advanceTo(timeMs: number): void {
		while (this.now < timeMs) {
			this.now += 1;
			for (let guard = 0; guard < 1000; guard++) {
				const immediate = this.immediates.entries().next().value;
				if (immediate !== undefined) {
					this.immediates.delete(immediate[0]);
					immediate[1]();
					continue;
				}
				const due = [...this.timers.entries()].find(([, timer]) => timer.dueMs <= this.now);
				if (due === undefined) {
					break;
				}
				this.timers.delete(due[0]);
				due[1].callback();
			}
		}
	}
}
