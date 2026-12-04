# ReactorGameSystem

## 模块职责

ReactorGameSystem 是 [GameSystem](../simulator/GameSystem/GameSystem.md) 的 Reactor 实现，供具体游戏继承。子类在构造函数中建立反应器网络并提供统一状态对象。

1. **推进方式**：按构造参数选择由宿主时钟驱动或自行连续推进。
2. **时刻映射**：把运行库的 tag 映射为逻辑时刻，报告上一项工作、下一项工作与当前所处的时刻。
3. **工作边界通知**：一个逻辑时刻的全部微步完成后通知订阅者。
4. **时间源安装**：把自己的物理时间源与唤醒源换成构造时给定的来源。

## 理想结构

```typescript
type ReactorTiming = { mode: "FixedStep"; clock: ClockPort } | { mode: "Continuous" };

abstract class ReactorGameSystem extends App implements GameSystem {
  constructor(timing: ReactorTiming, executionTimeout?: TimeValue);

  /** 统一状态对象，由子类提供。 */
  abstract readonly state: GameState;

  initialize(): void;
  getLastWorkTime(): GameTime;
  getNextWorkTime(): GameTime | null;
  onAdvance(listener: (time: GameTime) => void): () => void;
  onEvent(selection: string, listener: (payload: unknown) => void): () => void;

  /** 按所有权路径取得对应实体的事件总线；有事件的子类覆盖。 */
  protected getEventBus(path: string): EventBus;

  /** 系统当前所处的时刻：上一项工作 ≤ 当前 ≤ 下一项工作，随时钟前进。状态采集器用它对连续量求值。 */
  getCurrentTime(): GameTime;
  dispose(): void;
}
```

统一状态对象用 [ObservableState](./ObservableState.ts) 构造：每个字段路径对应一个读取函数，读取时直接取反应器自己持有的值，不保存副本。

## 关键设计决策

### 1. 推进方式在构造时确定

`FixedStep`：物理时间源与唤醒源都换到宿主时钟上，`Alarm` 由 [HostClockAlarm](./HostClockAlarm.ts) 转交时钟安排与取消，立即唤醒也经时钟投递。系统只被时钟的唤醒驱动，时钟暂停即停住，单步由拨钟完成。

`Continuous`：不接时钟，以运行库的快速模式运行，不等待时间。系统在一次任务内连续完成多项逻辑工作，时间预算用完后让出事件循环再继续，直到没有工作或被释放。物理时间源固定为零点，逻辑时刻因此与 `FixedStep` 下一样从 0 起算。

### 2. 系统不提供启停与推进入口

`initialize` 完成装配并开始接受调度，`dispose` 释放资源并停止后续推进。暂停、恢复、倍速、单步都由宿主时钟承担；连续推进只能通过释放结束。

### 3. 一个逻辑时刻在一次任务内完成

每次唤醒之后，系统同步执行当前时刻剩余的全部微步，只处理与当前时刻相同的工作。外部读取因此只会看到时刻之间的状态；工作边界通知在每个时刻发出一次。之后的时刻仍按时间门等待，逻辑时间不会超前于时钟。

### 4. 时间源属于系统自己

每个系统持有自己的物理时间源：`FixedStep` 下是构造时传入的宿主时钟，`Continuous` 下是零点。同一宿主内的系统时间一致，由宿主把同一个时钟交给它构造的每个系统来保证；不同宿主的系统、两种推进方式的系统可以在同一线程并存，互不影响。

### 5. 起始时刻没有工作边界通知

运行库在启动时执行起始时刻的反应，起始时刻不产生通知。`initialize` 返回时系统停在起始时刻，之后的工作尚未开始，两种推进方式相同：`FixedStep` 下等待时钟，`Continuous` 下从下一次任务开始连续推进。需要初始状态的订阅者在 `initialize` 之后读取一次。
