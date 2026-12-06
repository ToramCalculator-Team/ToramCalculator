# InteractiveSimulation（交互式模拟）

## 模块职责

`InteractiveSimulation` 主要负责提供一次交互式模拟：由用户操作驱动，实时呈现，可以同时运行多个方案。

1. 持有一次交互式模拟的四个组成部分：输入控制器、宿主、渲染器与生命周期控制器。
2. 向调用方提供用户输入、运行控制与呈现的入口。
3. 把消费端接到游戏系统的观察输出上。
4. 持有并释放这次模拟占用的全部资源。

## 理想结构

```typescript
/** 交互式模拟的创建参数。 */
interface InteractiveSimulationSpec {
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

class InteractiveSimulation {
  /**
   * 装配一次交互式模拟。
   *
   * @param id 模拟实例标识
   * @param spec 渲染器与执行位置
   * @param games 游戏注册表
   * @returns 装配完成的交互式模拟
   */
  static create(id: string, spec: InteractiveSimulationSpec, games: GameRegistry): Promise<InteractiveSimulation>;

  /** 游戏系统生命周期控制器；启动时给出方案列表与输入来源，停止时给出这次运行的输入录制。 */
  get lifecycle(): GameSystemLifecycleController<GameSystemStartOptions, readonly TimedCommand[]>;

  /** 游戏输入控制器。 */
  get input(): GameInputController;

  /** 游戏渲染器。 */
  get renderer(): GameRenderer;

  /**
   * 接入一个消费端。
   *
   * @param declaration 消费端的数据选择与发布配置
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

方案列表随启动参数给出，运行中不变。每次启动时，全部游戏系统从各自初始状态与逻辑时刻 0 开始，共用同一条输入指令序列。运行中加入的方案缺少此前的输入，对比结果失去意义。

### 2. 接入只提交一份声明

观察者一次覆盖全部游戏系统。状态样本每个方案一行，每一行附带该游戏系统的求值时刻；事件记录带方案序号。各游戏系统推进节奏不同时，呈现侧依据逻辑时刻区分。

### 3. 输入控制器唯一

实例是服务内唯一的交互式模拟，输入控制器与输入缓冲因此也唯一。全部游戏系统读取同一条指令序列，这是"相同操作"的实现方式。

### 4. 观察者与消费端一一对应

接入消费端时，实例先向宿主申请观察者，取得该观察者的输出缓冲后再交给渲染器创建消费端。移除时先停止消费端，再移除观察者；实例在一次接入操作中固定这两个动作的顺序。

### 5. 销毁按数据消费方向进行

实例先释放停止读取的消费端，再释放写入端的观察者与执行端，最后释放输入缓冲与生命周期资源。销毁过程与实例创建过程对称。

### 6. 组成部分按数据依赖装配

输入控制器先创建，它的输入缓冲连同游戏注册表和执行位置交给宿主；随后创建渲染器与生命周期控制器，生命周期控制器只依赖宿主的运行操作。装配完成时处于停止状态，游戏系统在启动时装载。第二线程模式下，创建入口等待执行端就绪。
