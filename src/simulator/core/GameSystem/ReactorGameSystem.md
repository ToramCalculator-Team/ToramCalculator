# ReactorGameSystem

## 模块职责

ReactorGameSystem 是 [GameSystem](./GameSystem.md) 的 Reactor 实现，具体游戏在它之上只提供反应器网络。

1. **推进**：在 `advance` 内同步处理事件队列，范围由截止时刻限定。
2. **输入**：把驱动方交付的带时刻输入经[输入反应器](./GameInputReactor.md)排进事件队列。
3. **时刻**：用逻辑时刻表达运行库的进度。
4. **工作边界**：一个逻辑时刻的全部微步完成后通知订阅者。
5. **观察出口**：持有统一状态对象的登记处与事件出口，实体经它们登记字段、发布事件。

## 理想结构

```typescript
abstract class ReactorGameSystem<TState, TCommand> extends App implements GameSystem {
  constructor();

  /** 可观察字段的登记处；实体创建时登记自己的字段，移除时注销。 */
  protected readonly observables: ObservableState;

  /** 统一状态对象：登记处的只读视图。 */
  readonly state: GameState;

  /** 输入反应器：子类把它的出口接到自己的反应器。 */
  protected readonly input: GameInputReactor<TState, TCommand>;

  initialize(): void;
  advance(inputs: readonly TimedCommand[], untilMs?: number): void;
  getLastWorkTime(): GameTime;
  onAdvance(listener: (time: GameTime) => void): () => void;
  onEvent(listener: (event: GameEvent) => void): () => void;

  /**
   * 为一个实体创建事件总线。
   *
   * @param source 实体的所有权路径
   * @returns 事件总线；它发布的事件带上 `source` 交给游戏系统的事件订阅者
   */
  protected createEventBus(source: string): EventBus;

  dispose(): void;
}
```

子类在构造函数中建立反应器网络，并连接输入反应器的两个出口。实体用 [ObservableState](./ObservableState.ts) 登记字段：每个字段路径对应一个读取函数，读取时直接取反应器自己持有的值；`define` 返回注销函数，实体移除时调用。实体的事件总线用 `createEventBus` 创建。

```typescript
class ToramGameSystem extends ReactorGameSystem<ToramInputState, ToramInputCommand> {
  constructor(environment: GameSystemEnvironment) {
    super();
    this.world = new World(this, environment.initialState, this.observables, (source) => this.createEventBus(source));
    this._connect(this.input.stateOut, this.world.inputState);
    this._connect(this.input.commandOut, this.world.inputCommand);
  }
}
```

## 关键设计决策

### 1. 事件队列只在 `advance` 内被处理

**设计理念**：推进的时机属于驱动方。

运行库的闹钟与立即唤醒都不安排唤醒任务，只把事件写入tag队列。`advance` 先把输入排进事件队列，再循环处理队首事件，直到队首晚于截止时刻或队列为空。队列为空时系统停在当前 tag，等待之后的输入。

### 2. 截止时刻是运行库的时间门

**设计理念**：用运行库已有的扩展点限定处理范围。

运行库以快速模式运行，是否处理下一个事件由 `_canProceed` 决定：事件的时刻不晚于截止时刻即可处理。`initialize` 期间没有截止时刻，只执行起始 tag 的启动反应。

### 3. 物理时间取截止时刻

**设计理念**：宿主是游戏系统所在世界的权威，物理时间由它给出。

反应读到的物理时间与物理动作的 tag 都取这次推进的截止时刻；输入序列已完整时取当前逻辑时刻。一次推进期间物理时间固定，同一次运行的多个游戏系统读到相同的值。

### 4. 逻辑时刻从 0 起算

逻辑时刻取 tag 的时刻，同刻序号取 tag 的微步。起始 tag 是时刻 0 的第 0 个微步，由启动反应占用；起始时刻的输入从下一个微步开始。

### 5. 工作边界按逻辑时刻发出

下一个事件属于之后的逻辑时刻，或这次推进结束时，当前时刻的工作已经完成，此时通知订阅者一次。订阅者因此只看到时刻之间的状态。起始时刻的通知在首次推进中发出，那时起始时刻的输入已经处理完。

### 6. 事件在内部订阅者之前交给出口

实体的事件总线发布事件时，先把事件交给游戏系统的事件出口，再分发给总线自己的订阅者。内部订阅者在响应中发布的后续事件因此排在这条事件之后，观察到的顺序与事实成立的顺序一致。

### 7. 对运行库的改动

`~/lib/Reactor` 是官方 reactor-ts 运行库，在它之上只有以下改动：

- `App._next()` 为受保护方法，供子类同步推进。
- `App._getPhysicalTime()`：物理时间的唯一读取点，子类覆盖。
- `App._onEventQueueEmpty()`：事件队列为空时的行为，子类覆盖。
- `Component` 用类型标记字段识别子类，文件之间可以按文件直接导入。
- 默认物理时间取自 `performance`，浏览器与 Node 通用。
- 启动时的依赖图与定时器调度信息走调试日志。
