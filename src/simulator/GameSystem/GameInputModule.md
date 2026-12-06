# GameInputModule（输入模块）

## 模块职责

输入模块是执行环境交给游戏系统的输入来源：一串按逻辑时刻排列的输入批次。

1. 给出每一批输入的逻辑时刻。
2. 在游戏系统的逻辑时间到达该时刻时，给出这一批的状态与命令。
3. 供同一次运行的全部游戏系统读取，各系统读到相同的批次。

## 理想结构

```typescript
/** 一项输入的负载：内容由游戏定义。 */
type GameInputPayload = Readonly<Record<string, unknown>>;

/** 一项输入：状态或命令。`kind` 之外的字段是负载。 */
type GameInput = { readonly kind: "state" | "command" } & GameInputPayload;

/** 同一逻辑时刻进入游戏系统的一批输入。 */
interface GameInputBatch {
  /** 这一时刻的状态；没有新状态时为 undefined。 */
  readonly state: GameInputPayload | undefined;
  /** 这一时刻的命令，按顺序排列。 */
  readonly commands: readonly GameInputPayload[];
}

interface GameInputModule {
  /**
   * 取得一批输入的逻辑时刻。各批的时刻严格递增。
   *
   * @param index 批次序号，从 0 开始
   * @returns 这一批的逻辑时刻，单位毫秒；没有这一批时返回 null
   */
  timeMsOf(index: number): number | null;

  /**
   * 读取一批输入。游戏系统在逻辑时间到达这一批的时刻时调用，并按序号逐批读取。
   *
   * @param index 批次序号
   * @returns 这一批的状态与命令
   * @throws 没有这一批，或读取没有按序号逐批进行时抛出错误
   */
  read(index: number): GameInputBatch;
}
```

## 关键设计决策

### 1. 输入模块与游戏系统的内部架构无关

**设计理念**：游戏系统契约只规定输入如何到达，游戏系统自己决定如何调度。

游戏系统从第 0 批开始，在每一批的时刻安排一项逻辑工作并读取这一批：状态先生效，命令按顺序逐条处理。`ReactorGameSystem` 的子类用[输入反应器](./GameInputReactor.md)完成这件事。

### 2. 批次按序号读取

**设计理念**：同一份输入供多个游戏系统使用。

批次由序号标识。同一次运行的全部游戏系统得到同一个输入模块，各自按序号读取，读到的内容相同。

### 3. 时刻先于内容

**设计理念**：游戏系统需要知道下一项工作在什么时候。

`timeMsOf` 在读取之前给出一批的时刻，游戏系统据此安排工作；连续推进时直接推进到该时刻。内容在到达该时刻时才确定：实时输入在采样时刻才读取输入缓冲。

### 4. 状态与命令分开

**设计理念**：连续量可以合并，离散事实逐条保留。

一批至多一项状态，取这一时刻的最新值；命令保持顺序，逐条处理。

### 5. 负载按原样传递

**设计理念**：输入的含义属于游戏。

输入模块只区分状态与命令，负载的类型由游戏系统给出。
