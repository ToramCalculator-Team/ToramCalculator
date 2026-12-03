# SimulationInstance（交互式模拟）

## 模块职责

`SimulationInstance` 表示一次交互式模拟：用户操作驱动，实时呈现，可以同时装载多个方案。

1. 创建输入控制器，取得它创建的输入缓冲。
2. 创建宿主，传入实验列表、输入缓冲、游戏实现和执行位置；宿主为每个实验装载一个游戏系统。
3. 创建渲染器和生命周期控制器；生命周期控制器只依赖宿主的运行操作。
4. 按需接入消费端：先向宿主申请观察者并取得观察者创建的输出缓冲，再把缓冲交给渲染器创建消费端；观察者与消费端一一对应。
5. 销毁时按数据消费方向释放资源：先停止渲染器持有的消费端，再释放宿主的观察者与执行端，最后释放输入控制器与生命周期控制器。

实例创建完成时游戏系统已装载并处于停止状态。第二线程模式下，创建入口等待执行端就绪。

## 理想结构

```typescript
/** 交互式模拟的创建参数。 */
interface SimulationInstanceSpec {
  /** 实验列表，每个实验对应一个方案。 */
  experiments: readonly Experiment[];
  /** 输入控制器设计。 */
  input: GameInputDesign;
  /** 渲染器构造入口。 */
  renderer: GameRendererFactory;
  /** 宿主执行位置。 */
  execution: ExecutionPlacement;
}

/** 消费端句柄。 */
interface ConsumerHandle {
  /**
   * 停止消费端并移除对应观察者。
   *
   * @returns 资源释放完成的 Promise
   */
  close(): Promise<void>;
}

class SimulationInstance {
  /**
   * 装配一次交互式模拟。
   *
   * @param id 模拟实例标识
   * @param spec 实验列表、输入控制器、渲染器与执行位置
   * @returns 装配完成的交互式模拟
   */
  static create(id: string, spec: SimulationInstanceSpec): Promise<SimulationInstance>;

  /** 游戏系统生命周期控制器。 */
  get lifecycle(): GameSystemLifecycleController;

  /** 游戏输入控制器。 */
  get input(): GameInputController;

  /** 游戏渲染器。 */
  get renderer(): GameRenderer;

  /**
   * 接入一个消费端。
   *
   * @param declaration 消费端的数据选择与采样配置
   * @returns 关闭消费端与对应观察者的句柄
   */
  attachConsumer(declaration: ObserverDeclaration): Promise<ConsumerHandle>;

  /**
   * 销毁模拟实例及其持有的全部模块与缓冲。
   *
   * @returns 资源释放完成的 Promise
   */
  dispose(): Promise<void>;
}
```

## 关键设计决策

### 1. 方案集合在一次运行内固定

增删方案只在停止状态下进行。下一次启动时，全部游戏系统从各自初始状态与逻辑时刻 0 开始，共用同一条输入指令序列。运行中加入的方案缺少此前的输入，对比结果失去意义。

### 2. 观察者采集全部方案

接入消费端只提交一份声明，观察者一次读取覆盖全部游戏系统。样本按方案分行，并附带各方案当前的逻辑时刻；方案推进节奏不同时，呈现侧依据逻辑时刻区分。

### 3. 输入控制器唯一

实例是服务内唯一的交互式模拟，输入控制器与输入缓冲因此也唯一。全部游戏系统读取同一条指令序列，这是"相同操作"的实现方式。

### 4. 观察者与消费端一一对应

接入消费端时，实例先向宿主申请观察者，取得该观察者的输出缓冲后再交给渲染器创建消费端。移除时先停止消费端，再移除观察者；实例在一次接入操作中固定这两个动作的顺序。

### 5. 销毁按数据消费方向进行

实例先释放停止读取的消费端，再释放写入端的观察者与执行端，最后释放输入缓冲与生命周期资源。销毁过程与实例创建过程对称。
