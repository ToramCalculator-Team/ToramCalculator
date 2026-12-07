# GameInputModule（输入模块）

## 模块职责

输入模块是实时驱动方的输入来源：驱动方每次推进前读取一次，把读到的输入交给这次运行的全部游戏系统。

1. 给出上次读取之后、到这次推进的截止时刻为止的输入。
2. 为每项输入确定逻辑时刻。

批量模拟的输入来源就是方案的输入指令队列本身。

## 理想结构

```typescript
/** 一项输入的负载：内容由游戏定义。 */
type GameInputPayload = Readonly<Record<string, unknown>>;

/** 一项输入：状态或命令。`kind` 之外的字段是负载。 */
type GameInput = { readonly kind: "state" | "command" } & GameInputPayload;

/** 一条输入指令：带逻辑时刻的一项输入。 */
interface TimedCommand {
  readonly timeMs: number;
  readonly input: GameInput;
}

interface GameInputModule {
  /**
   * 读取上次读取之后、到指定时刻为止的输入。
   *
   * @param untilMs 这次推进的截止逻辑时刻，单位毫秒；逐次递增
   * @returns 按时刻排列的输入指令，时刻不晚于 `untilMs`
   */
  read(untilMs: number): readonly TimedCommand[];
}
```

两种实现：

```text
实时：输入控制器 → 输入缓冲 → 缓冲采集器 ┐
                                        ├→ read(untilMs) → 驱动方 → 全部游戏系统
回放：输入指令队列 → 回放器 ─────────────┘
```

## 关键设计决策

### 1. 输入模块属于驱动方

**设计理念**：游戏系统只接收带时刻的输入。

驱动方读取一次，把同一段输入交给每个游戏系统，各系统因此得到相同的输入。读到的内容同时就是输入录制。

### 2. 输出是带时刻的输入指令

**设计理念**：与方案的输入指令队列同一种形态。

[缓冲采集器](./InputBufferSampler.md)把时刻记为读取的截止时刻，[回放器](./InputReplayer.md)保留指令自己的时刻。录制下来的输入可以直接作为方案的输入指令队列。

### 3. 负载按原样传递

**设计理念**：输入的含义属于游戏。

输入模块只区分状态与命令，负载的类型由游戏系统给出。
