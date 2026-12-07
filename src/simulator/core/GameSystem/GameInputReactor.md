# GameInputReactor（输入反应器）

## 模块职责

输入反应器把带时刻的输入发布到反应器网络，由 [ReactorGameSystem](./ReactorGameSystem.md) 持有。

1. 把一段输入按时刻分批，每一批排到它的逻辑时刻。
2. 一批的状态在这一批到达的微步写到状态出口，命令依次占后续微步写到命令出口。
3. 校验输入：时刻是按顺序排列的非负整数毫秒，输入类型是状态或命令。
4. 按类型参数给出两个出口的负载类型。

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

  constructor(container: Reactor);

  /**
   * 把一段输入排到各自的逻辑时刻。在两次推进之间调用。
   *
   * @param inputs 按时刻排列的输入指令
   * @throws 指令的时刻不是按顺序排列的非负整数毫秒、早于当前逻辑时刻，或输入类型未知时抛出错误
   */
  schedule(inputs: readonly TimedCommand[]): void;
}
```

## 关键设计决策

### 1. 分批是 Reactor 的需要

**设计理念**：一个端口在一个 tag 上只有一个值。

同一时刻的输入归为一批：状态取最后一项，命令保持顺序。一批作为一个动作事件进入事件队列，与游戏内部的事件一起按 tag 排序。

### 2. 发布规则只有一处实现

**设计理念**：一致性由构造保证。

状态先发布，命令逐条各占一个微步。实时输入、回放与批量都经同一个输入反应器进入网络，同一份带时刻的输入因此落在同一时刻与微步。

### 3. 输入的 tag 由逻辑时刻决定

一批的 tag 是它的时刻的第 0 个微步；时刻等于当前逻辑时刻时取下一个微步，起始时刻的输入属于这种情况。
