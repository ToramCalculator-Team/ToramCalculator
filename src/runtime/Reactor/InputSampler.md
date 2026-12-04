# InputSampler

## 模块职责

1. **读取输入快照**：按采样周期从输入缓冲读取一份完整快照，发布号不变时不产生事件。
2. **状态零阶保持**：把方向、步态、强度等连续量写入网络内持久的输入状态。
3. **命令逐条入 tag**：把离散命令按发布顺序调度为当前 tag 的后续微步，保证不丢失、不合并。
4. **确定输入分辨率**：采样周期是控制器输入的可观测分辨率，也是输入延迟的上界。
5. **切换输入源**：实时模式读共享缓冲，回放模式读输入日志，网络路径不变。
6. **随宿主时钟暂停**：采样定时器由宿主时钟调度；暂停停钟后不触发，恢复时继续调度。

---

## 理想结构

### 核心依赖

```typescript
class InputSampler extends Reactor {
  // 采样周期：输入分辨率
  private timer: Timer;

  // 输入源：实时缓冲或回放日志
  private source: InputSource;

  // 连续量出口：由成员在采样 tag 上锁存
  private stateOut: OutPort<InputState>;

  // 离散命令出口：每个微步一条
  private commandOut: OutPort<InputCommand>;

  // 离散命令：同 tag 后续微步逐条触发
  private commandAction: Action<InputCommand>;

  // 最近一次已消费的发布号
  private lastSeq: number;
}
```

### 构造

```typescript
/**
 * 构造输入采样器
 *
 * @param container 所属 reactor
 * @param period 采样周期
 * @param source 输入源
 */
constructor(container: Reactor, period: TimeValue, source: InputSource)
// TODO:
// - 建立周期 Timer
// - 建立状态出口与命令动作
// - 初始化发布号
```

### 采样

```typescript
/**
 * 采样一次输入
 *
 * 读取快照；发布号与上次相同则直接返回，不写端口、不调度命令。发布号变化时，
 * 先写连续量出口，再把离散命令按发布顺序调度到当前 tag 的后续微步。
 */
private sample(): void
// TODO:
// - 读取快照；读取失败时保留上一次状态
// - 发布号未变化时直接返回
// - 写连续量出口
// - 逐条调度离散命令
```

### 输入源

```typescript
/**
 * 输入源接口
 *
 * 实时源读共享缓冲，回放源读输入日志。采样器只依赖这个接口，不感知数据来源。
 */
interface InputSource {
  /**
   * 读取当前采样点的快照
   *
   * @param tag 当前逻辑时间
   * @returns 快照；没有新数据时返回 null
   */
  read(tag: Tag): InputSnapshot | null;
}
```

```typescript
/**
 * 切换输入源
 *
 * @param source 新的输入源
 */
setSource(source: InputSource): void
```

### 检查点

```typescript
/**
 * 捕获输入采样状态
 *
 * 保存最近发布号与当前连续量，恢复后不重复消费已入账的命令。
 *
 * @returns 输入采样状态
 */
captureCheckpoint(): InputSamplerCheckpoint

/**
 * 恢复输入采样状态
 *
 * @param checkpoint 输入采样状态
 */
restoreCheckpoint(checkpoint: InputSamplerCheckpoint): void
```

---

## 关键设计决策

### 1. 采样器在网络内

**设计理念**：产生 tag 的适配器必须在网络内，时间基准才唯一。

采样器读取外部输入后要产生事件；如果它在网络外，只能通过物理动作注入，tag 就来自平台时钟，重放失效。

### 2. 采样周期就是输入分辨率

**设计理念**：输入通道只能观察控制器发布过的值。

控制器按自己的频率发布，采样器高于该频率不会增加信息，低于该频率会丢失命令。周期取控制器发布周期或它的整数倍，具体值由输入延迟预算决定。

### 3. 状态与命令分开

**设计理念**：连续量可以合并，离散事实不能合并。

方向、步态、强度取最新值；按键、技能、闪避等命令逐条消费。一个采样周期内出现多条命令时，按发布顺序调度到同一 tag 的递增微步，不能只保留最后一条。

### 4. 发布号去重

**设计理念**：没有变化的输入不产生事件。

发布号未变化时，采样只做零阶保持，不写端口、不调度动作。网络不会因为输入采样而空转。

### 5. 输入源可替换

**设计理念**：实时与回放共用同一条网络路径。

采样器只依赖输入源接口。实时源读共享缓冲，回放源按 tag 读日志；网络、成员与采集器不需要知道当前是哪种模式。

### 6. 采样受宿主时钟控制

**设计理念**：模拟暂停由唯一时钟表达，网络定时工作与时钟保持一致。

采样器的周期工作使用宿主时钟。暂停时宿主停钟，采样器不触发；恢复时继续按周期采样。控制器可以独立运行并继续写入其邮箱，因此恢复后的读取结果由输入数据形状决定：连续状态读取最新值，离散命令按邮箱的消费规则处理。采样器不自行实现暂停闸门。
