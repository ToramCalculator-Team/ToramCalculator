# SimulationService

## 模块职责

`SimulationService` 主要负责向业务层提供交互式模拟与批量实验。

1. 按创建参数创建交互式模拟；已有交互式模拟时拒绝创建。
2. 提供当前交互式模拟的读取入口。
3. 关闭当前交互式模拟。
4. 把批量实验提交到 worker 池，返回运行记录。
5. 服务关闭时关闭交互式模拟并关闭 worker 池。

## 理想结构

```typescript
interface SimulationServiceConfig {
  /** 游戏注册表；交互式模拟按方案中的游戏标识取得游戏系统的类。 */
  games: GameRegistry;
  /** 批量 worker 文件的地址；该文件装配游戏注册表并调用 `serveBatchWorker`。 */
  batchWorkerUrl: string;
  /** 批量 worker 数量上限。 */
  maxBatchWorkers?: number;
}

class SimulationService {
  constructor(config: SimulationServiceConfig);

  /** 启动 worker 池；应用启动时调用一次。 */
  start(): void;

  /**
   * 创建交互式模拟。
   *
   * @param spec 渲染器与执行位置
   * @returns 处于停止状态的交互式模拟
   * @throws 已有交互式模拟时抛出错误
   */
  createInteractive(spec: InteractiveSimulationSpec): Promise<InteractiveSimulation>;

  /** 当前交互式模拟；没有时返回 null。 */
  get interactive(): InteractiveSimulation | null;

  /**
   * 关闭当前交互式模拟。
   *
   * @returns 资源释放完成的 Promise
   */
  closeInteractive(): Promise<void>;

  /**
   * 提交一个批量实验。
   *
   * @param task 方案、终止条件与记录声明
   * @returns 实验结束后的运行记录
   * @throws 服务尚未启动，或任务在 worker 中失败、超时时抛出错误
   */
  submitBatch(task: BatchSimulationTask): Promise<ExperimentRecord>;

  /**
   * 关闭交互式模拟与 worker 池。
   *
   * @returns 资源释放完成的 Promise
   */
  dispose(): Promise<void>;
}
```

## 关键设计决策

### 1. 交互式模拟唯一

时钟、输入控制器与渲染器各只有一份，服务通过拒绝第二次创建来保证这一点。调用方需要更换模拟内容时，先关闭当前交互式模拟再创建。

### 2. 批量实验经 worker 池执行

一次批量实验在池的一个 worker 中完整运行。方案、终止条件与记录声明都是可跨线程传输的纯数据；游戏系统的类按方案中的游戏标识由 worker 侧的游戏注册表给出。多次实验的提交顺序与完成顺序不保证一致，结果按各自的 Promise 交付。

### 3. 服务是运行资源的唯一所有者

交互式模拟的执行端与批量任务共用线程资源，由服务统一创建和回收。业务层只持有服务，不直接创建 worker。

### 4. 游戏注册表在主线程与 worker 各装配一次

交互式模拟在主线程构造游戏系统，批量实验在 worker 内构造。应用用同一份游戏注册表装配两处：主线程把它交给服务，批量 worker 文件把它交给 `serveBatchWorker`。

### 5. worker 池由显式入口启动

服务的构造只保存配置。worker 在 `start` 时创建，应用启动时调用一次；启动之前提交批量实验会失败。
