# InputBuffer（输入缓冲）

## 模块职责

输入缓冲主要负责在写与读取方之间传递输入，两方可以位于不同线程。

1. 保存最新的状态输入与全部命令输入，命令保持写入顺序。
2. 向读取方交付它上次读取之后的新输入。（这里有问题，输入方不应该在乎读取情况，输入缓冲是读取方无关的内容）
3. 让写入方与读取方使用同一份布局。

## 理想结构

```typescript
/** 输入缓冲的容量。 */
interface InputBufferCapacity {
  /** 状态槽容量，单位字节。 */
  readonly stateBytes: number;
  /** 命令日志容量，单位字节。 */
  readonly commandLogBytes: number;
}

/**
 * 按容量创建输入缓冲。
 *
 * @param capacity 状态槽与命令日志的容量
 * @returns 写入了布局信息的输入缓冲
 */
function createInputBuffer(capacity: InputBufferCapacity): SharedArrayBuffer;

/**
 * 把一项输入写入输入缓冲。
 *
 * @param buffer 输入缓冲
 * @param input 一项输入
 * @throws 输入类型未知、状态超出状态槽容量或命令日志已满时抛出错误
 */
function writeInput(buffer: SharedArrayBuffer, input: GameInput): void;

interface InputBufferReader {
  /**
   * 读取上次读取之后写入的输入。
   *
   * @returns 上次读取之后写入的最新状态与命令；命令按写入顺序排列
   */
  read(): GameInputBatch;
}

/**
 * 创建输入缓冲的读取方。
 *
 * @param buffer 输入缓冲
 * @returns 从当前写入位置开始读取的读取方
 * @throws 缓冲的布局版本与当前实现不一致时抛出错误
 */
function createInputBufferReader(buffer: SharedArrayBuffer): InputBufferReader;
```

## 关键设计决策

### 1. 布局单源

**设计理念**：写入与读取共用一份编解码。

创建方把布局版本与状态槽容量写在缓冲头部。读取方从头部取得布局并校验版本，两侧因此使用同一份布局。

### 2. 读取位置属于读取方

**设计理念**：一次运行只看到自己的输入。

状态保存最新值，命令只追加，读取不消费数据。读取方从创建时的写入位置开始读取；每次运行的周期采集器创建自己的读取方。

### 3. 输入的时刻由读取决定

**设计理念**：输入侧与逻辑时间解耦。

写入的输入只有内容。它在被读到的那个逻辑时刻生效，暂停与倍速下输入侧照常写入。
