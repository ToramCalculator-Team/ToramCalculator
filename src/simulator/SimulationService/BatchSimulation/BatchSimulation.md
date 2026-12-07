# BatchSimulation

## 模块职责

批量模拟任务运行一个方案到终止条件，并返回运行记录。一个任务对应一次批量实验。

1. 用方案的游戏标识、初始状态与输入指令队列运行一个游戏系统。
2. 连续推进：逻辑工作逐项完成，推进速度只取决于计算。
3. 按记录声明记录状态字段的变化点。
4. 在终止条件成立或没有后续工作时结束运行，交付运行记录。
5. 在主线程之外执行，把任务的失败与超时上报给提交方。

## 理想结构

```typescript
/** 一次批量运行。 */
interface BatchSimulationTask {
  /** 待验证的方案。 */
  scheme: Scheme;
  /** 终止条件。 */
  termination: TerminationConditions;
  /** 参与记录的字段：统一状态对象的字段路径。 */
  recording: readonly string[];
}

/** 运行记录。 */
interface ExperimentRecord {
  /** 每个字段一条变化点序列。 */
  series: readonly FieldSeries[];
  /** 终止原因与终止时的逻辑时刻。 */
  termination: TerminationResult;
}

/**
 * 运行一次批量实验。
 *
 * @throws 游戏注册表中没有方案的游戏标识时抛出错误
 */
function runBatchSimulation(task: BatchSimulationTask, games: GameRegistry): Promise<ExperimentRecord>;

/**
 * worker 入口：在当前 worker 中按注册表执行池分配的批量任务。
 *
 * 应用的 worker 文件装配注册表后调用一次。
 */
function serveBatchWorker(games: GameRegistry): void;

/** 批量任务池：把任务分配给空闲的 worker，返回运行记录。 */
class BatchWorkerPool {
  constructor(config: { workerUrl: string; maxWorkers?: number; taskTimeoutMs?: number });

  /** 创建 worker。 */
  start(): void;

  /**
   * @throws 任务在 worker 中失败或超时时抛出错误
   */
  run(task: BatchSimulationTask): Promise<ExperimentRecord>;

  shutdown(): Promise<void>;
}
```

## 关键设计决策

### 1. 连续推进

任务按方案的游戏标识从游戏注册表取得游戏系统的类，以 `Continuous` 方式构造，不接时钟：游戏系统按事件顺序逐项完成逻辑工作，每项结束后立即处理下一项。事件队列为空时运行以 `workExhausted` 结束。

### 2. 输入在指令的时刻生效

任务用方案的指令队列创建[回放器](../GameSystem/InputReplayer.md)。回放器按指令的时刻给出输入批次，游戏系统在每一批的时刻读取。交互式模拟录制的指令带采样时刻，回放时在同一时刻按同一顺序生效，轨迹因此相同。

### 3. 记录器先于终止观察者订阅

任务按记录声明创建记录器，按终止条件创建终止观察者。两者订阅同一条工作边界通知，记录器在前。终止时刻的状态已经被记录，终止观察者随后上报，任务在这次通知内释放游戏系统并把记录器的结果封闭为运行记录，之后不再有新的变化点。

### 4. 初始状态进入记录

起始时刻没有工作边界通知。任务在 `initialize` 之后让记录器采样一次、让终止观察者判断一次；记录因此从初始值开始，没有任何工作的方案也能结束。

### 5. 任务在 worker 中执行

任务在 worker 池的一个 worker 中运行。任务与运行记录都是可跨线程传输的纯数据。游戏注册表在 worker 侧装配：应用提供一个 worker 文件（`src/worker/batchSimulation.worker.ts`），用游戏注册表调用 `serveBatchWorker`；主线程只把这个文件的地址交给池。批量任务不占用主线程。

### 6. 确定性任务不重试

同一方案重复运行结果相同，失败的任务重试仍会失败。任务失败或超时时池直接上报错误，超时的 worker 由池回收并替换。

### 7. 一个任务一个实验

任务之间互不依赖，由池按可用 worker 分配。提交顺序与完成顺序不保证一致。
