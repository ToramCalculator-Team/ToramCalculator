# GameInputReactor（输入反应器）

## 模块职责

输入反应器把[输入模块](./GameInputModule.md)的输入批次发布到反应器网络，供 `ReactorGameSystem` 的子类装配。

1. 在每一批的时刻读取这一批，并把下一批调度到它的时刻。
2. 状态在该时刻的第 0 个微步写到状态出口，命令依次占后续微步写到命令出口。
3. 按类型参数给出两个出口的负载类型。

## 理想结构

```typescript
class GameInputReactor<
  TState extends GameInputPayload = GameInputPayload,
  TCommand extends GameInputPayload = GameInputPayload,
> extends Reactor {
  /** 状态出口：只在发布状态的那个 tag 上有值。 */
  readonly stateOut: OutPort<TState>;

  /** 命令出口：每个微步一条。 */
  readonly commandOut: OutPort<TCommand>;

  /**
   * @param container 所属反应器
   * @param input 执行环境给出的输入模块
   */
  constructor(container: Reactor, input: GameInputModule);
}
```

用法：游戏系统在构造函数中创建输入反应器，把两个出口连接到自己的反应器。

```typescript
const input = new GameInputReactor<ToramInputState, ToramInputCommand>(this, environment.input);
this._connect(input.stateOut, this.world.inputState);
this._connect(input.commandOut, this.world.inputCommand);
```

## 关键设计决策

### 1. 输入的 tag 在网络内产生

**设计理念**：产生 tag 的适配器在网络内，时间基准才唯一。

输入反应器用自己的动作把每一批调度到它的时刻，在该时刻读取这一批，再把下一批调度到它的时刻。输入落在哪个 tag 由网络自己的调度决定。

### 2. 发布规则只有一处实现

**设计理念**：一致性由构造保证。

一批输入的状态在该时刻的第 0 个微步写到状态出口，命令依次占后续微步写到命令出口。实时输入与回放经同一个输入反应器进入网络，同一份输入因此落在同一时刻与微步，输入录制回放后轨迹相同。

### 3. 只在有输入批次的时刻产生工作

**设计理念**：工作时刻由输入模块给出。

回放器的最后一批读完后，输入反应器不再安排工作，连续推进因此能够结束。周期采集器每个采样时刻都有一批，游戏系统按采样周期被唤醒。
