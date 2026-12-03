# GameSystemHost

## 模块职责

`GameSystemHost` 是交互式模拟持有的游戏系统运行环境。

1. 按方案列表装载游戏系统，每个方案一个，维护游戏系统注册表；游戏系统在启动时构造。
2. 持有唯一宿主时钟，以 `FixedStep` 方式构造游戏系统并注入时钟；构造后调用 `initialize` 完成装配，再让时钟前进。运行命令转给时钟。
3. 把输入控制器创建的输入缓冲交给每个游戏系统；游戏系统自行读取。
4. 按观察者声明创建状态观察者或事件观察者，返回观察者编号与观察者创建的输出缓冲；状态观察者按声明的采样周期读取并发布样本。
5. 执行生命周期控制器已接受的启动、暂停、恢复、停止操作，并回报确认结果。停止时停住时钟并卸载游戏系统，观察者随游戏系统一起移除，重新启动后由消费端重新接入。
6. 销毁时移除全部观察者，释放游戏系统、逻辑时钟和执行端资源。

输入缓冲与观察输出缓冲的布局由生产方与消费方约定，宿主负责传递缓冲。

## 理想结构

```typescript
/** 状态观察声明。 */
interface StateObserverDeclaration {
  kind: "state";
  /** 消费端选择的数据字段。 */
  selection: readonly string[];
  /** 采样周期，单位毫秒；真实时间，不随倍速变化。 */
  samplePeriodMs: number;
}

/** 事件观察声明。 */
interface EventObserverDeclaration {
  kind: "event";
  /** 消费端订阅的事件名。 */
  selection: readonly string[];
  /** 事件缓冲容量，单位事件数；容量不足时显形失败。 */
  capacity: number;
}

/** 消费端声明的观察需求。 */
type ObserverDeclaration = StateObserverDeclaration | EventObserverDeclaration;

/** 观察者创建结果。 */
interface ObserverRegistration {
  observerId: number;
  /** 观察者创建并持续写入的输出缓冲，布局随观察者种类与声明决定。 */
  output: SharedArrayBuffer;
}

interface GameSystemHostOptions {
  /** 执行位置。 */
  execution: "same-thread" | "second-thread";
  /** 游戏实现。 */
  game: GameImplementation;
  /** 方案列表，每个方案装载一个游戏系统。 */
  schemes: readonly Scheme[];
  /** 输入控制器创建的输入缓冲。 */
  input: SharedArrayBuffer;
}

class GameSystemHost {
  /**
   * 创建宿主并在执行端装载全部游戏系统。
   *
   * @param options 执行位置、游戏实现、方案列表与输入缓冲
   * @returns 游戏系统已装载的宿主
   */
  static create(options: GameSystemHostOptions): Promise<GameSystemHost>;

  /**
   * 启动游戏系统逻辑时间。
   *
   * @returns 执行端确认完成的 Promise
   */
  start(): Promise<void>;

  /**
   * 暂停游戏系统逻辑时间。
   *
   * @returns 执行端确认完成的 Promise
   */
  pause(): Promise<void>;

  /**
   * 恢复游戏系统逻辑时间。
   *
   * @returns 执行端确认完成的 Promise
   */
  resume(): Promise<void>;

  /**
   * 停止游戏系统逻辑时间。
   *
   * @returns 执行端确认完成的 Promise
   */
  stop(): Promise<void>;

  /**
   * 按消费端声明创建观察者。
   *
   * @param declaration 数据选择与发布配置
   * @returns 观察者编号与观察者创建的输出缓冲
   */
  addObserver(declaration: ObserverDeclaration): Promise<ObserverRegistration>;

  /**
   * 移除观察者。
   *
   * @param observerId 观察者编号
   * @returns 观察者资源释放完成的 Promise
   */
  removeObserver(observerId: number): Promise<void>;

  /**
   * 释放宿主、观察者与执行端资源。
   *
   * @returns 资源释放完成的 Promise
   */
  dispose(): Promise<void>;
}
```

## 关键设计决策

### 1. 全部游戏系统共用时钟与输入

宿主只有一份时钟，随游戏系统装载而创建、卸载而释放，因此每次启动都从逻辑时刻 0 开始。全部游戏系统按这份时钟读取时间与等待，因此按相同逻辑时刻被唤醒。输入缓冲同样只有一份，游戏系统各自维护读取位置。

### 2. 观察者只读

状态采集器按消费端声明的采样周期读取全部游戏系统的状态，对连续量求值并发布样本；事件采集器由事件源驱动。读取不影响推进，接入与否不改变模拟结果。输出缓冲只保存最新样本，采样周期由消费端声明决定。

采集器是游戏层代码，从自己的游戏系统取时钟；`createObserver(gameSystem, declaration)` 的签名不因此改变。

### 3. 事件观察者的容量不足时显形失败

事件观察声明包含容量，容量由消费端的数据选择与刷新节奏决定。容量不足说明游戏系统与消费端的节奏协调有误，属于装配错误；写出失败时上报并停止写出，不丢弃事件。

### 4. 宿主执行运行命令，不判断运行状态

运行状态由生命周期管理持有。宿主只把启停命令转给时钟：启动时装载游戏系统并让时钟前进，暂停与恢复只改变时钟是否前进，停止时停住时钟并卸载游戏系统。因此停止与暂停的实际差别落在游戏系统是否装载，时钟本身只回答时间是否前进。

### 5. 执行位置在创建时确定一次

创建参数包含执行位置。宿主据此选择时钟与游戏系统所在线程，以及命令的传输方式。生命周期控制器和渲染器使用同一套接口，两种执行位置下代码一致。
