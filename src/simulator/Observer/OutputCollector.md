# OutputCollector

## 模块职责

OutputCollector 是游戏状态数据的观察者，订阅游戏系统的工作边界通知，在选中字段变化时把最新样本交给宿主输出通道。

1. **选择**：按消费者声明，从统一状态对象中检出所需的字段。
2. **订阅**：登记游戏系统的工作边界通知，每项逻辑工作完成后收到一次调用。
3. **投影**：把状态对象中的数据转换为消费者需要的形状。
4. **发布**：读取选中字段并写入输出通道；没有变化时不重复写入。
5. **输出**：把最新样本交给宿主输出通道，由其写出、发布并跨线程传递。
6. **失败**：采样或写出失败时停止写出并上报。

每个采集器服务一个消费者。

## 理想结构

```typescript
class OutputCollector {
  /** 消费者声明：选择字段。 */
  private readonly declaration: CollectorDeclaration;

  /** 游戏系统的统一状态对象。 */
  private readonly state: SystemState;

  /** 宿主输出通道：缓冲、布局、发布号与跨线程传递。 */
  private readonly channel: OutputChannelHandle;
}
```

```typescript
/**
 * 构造采集器
 *
 * @param declaration 消费者声明
 * @param state 游戏系统的统一状态对象
 * @param channel 宿主输出通道句柄
 */
constructor(
  declaration: CollectorDeclaration,
  state: SystemState,
  channel: OutputChannelHandle,
)

/**
 * 开始采集
 *
 * 立即发布首帧，并登记工作边界通知。
 */
start(): void

/**
 * 停止采集
 *
 * 取消工作边界登记；通道由宿主释放。
 */
stop(): void

/**
 * 采集诊断
 *
 * @returns 发布次数、写出耗时与失败计数
 */
getStats(): ObserverStats
```

### 声明

```typescript
interface CollectorDeclaration {
  /** 从状态对象检出的字段路径。 */
  readonly selection: readonly StateFieldPath[];
}
```

字段路径引用状态对象已有的结构，字段与值的类型由状态对象的类型定义约束；消费者只声明选择。

### 输出通道

宿主输出通道负责缓冲分配、布局派生与校验、发布号与跨线程传递。采集器只提交投影后的样本和它的逻辑时刻。

```typescript
interface OutputChannelHandle {
  /**
   * 写出最新样本
   *
   * @param sample 投影后的样本
   * @param time 样本对应的逻辑时刻
   */
  write(sample: Sample, time: SimulationTime): void;

  /** 释放通道与缓冲。 */
  close(): void;
}
```

## 关键设计决策

### 1. 观察不参与因果链

采集器只读取状态对象，不写入；观察者的接入与移除不改变模拟结果与推进顺序。

### 2. 发布发生在工作边界

每项逻辑工作完成后读取并发布；读取方取得的是已结算的状态。没有变化的字段不重复写入。

### 3. 缓冲保存最新样本

输出缓冲只保存最新样本与发布号，读取方按自己的刷新频率取用，不需要容量与溢出策略。需要完整变化历史时使用记录器。
