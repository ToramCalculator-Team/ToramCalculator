# GameSystemHost

## 模块职责

`GameSystemHost` 是交互式模拟中游戏系统的运行环境，主要负责：在同一份逻辑时间与同一份输入下运行一组方案的游戏系统。

1. 为每个方案运行一个游戏系统，游戏系统由方案的游戏标识与初始状态确定。
2. 持有全部游戏系统共用的逻辑时间，按运行命令控制它是否前进。
3. 向全部游戏系统提供同一份输入，输入来自用户的实时操作或一份输入指令队列；保存一次运行的输入录制并交付给调用方。
4. 按消费端的观察声明提供状态与事件的观察输出。
5. 持有并释放游戏系统、逻辑时间与观察者占用的资源。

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
  /** 游戏注册表。 */
  games: GameRegistry;
  /** 输入控制器创建的输入缓冲。 */
  input: SharedArrayBuffer;
}

/** 输入来源：`live` 由缓冲采集器读取输入缓冲，`replay` 由回放器回放方案的输入指令队列。 */
type InputSource = "live" | "replay";

/** 一次运行的启动参数。 */
interface GameSystemStartOptions {
  /** 方案列表：游戏标识相同，每个方案装载一个游戏系统；回放时使用它们共用的输入指令队列。 */
  schemes: readonly Scheme[];
  /** 输入来源。 */
  input: InputSource;
}

class GameSystemHost {
  /**
   * 创建宿主。游戏系统在启动时装载。
   *
   * @param options 执行位置、游戏注册表与输入缓冲
   * @returns 创建完成的宿主
   */
  static create(options: GameSystemHostOptions): Promise<GameSystemHost>;

  /**
   * 按方案装载游戏系统并启动逻辑时间。
   *
   * @param options 方案列表与输入来源
   * @returns 执行端确认完成的 Promise
   * @throws 方案列表为空、方案的游戏标识不一致或不在游戏注册表中，或回放的输入指令队列不一致时抛出错误
   */
  start(options: GameSystemStartOptions): Promise<void>;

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
   * 停止游戏系统逻辑时间并卸载游戏系统。
   *
   * @returns 这次运行的输入录制，可以直接作为方案的输入指令队列
   */
  stop(): Promise<readonly TimedCommand[]>;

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

### 1. 宿主按推进周期驱动全部游戏系统

宿主只有一份时钟，随游戏系统装载而创建、卸载而释放，因此每次启动都从逻辑时刻 0 开始。每个推进周期宿主做一次推进：从输入模块读取到当前推进时刻为止的输入，把同一段输入交给每个游戏系统并推进到这一时刻，再向时钟登记下一次推进。全部游戏系统因此在相同的逻辑时刻得到相同的输入。推进时刻是推进周期的整数倍；时钟落后时跳过中间的时刻，它们的输入并入这一次。

推进周期由宿主规定，是输入的可观测分辨率，也是输入与游戏内部工作被处理的延迟上界。同一次运行的方案属于同一个游戏，差异只来自各自的初始状态；回放时全部方案共用同一份输入指令队列，启动时校验。

### 2. 游戏系统在启动时装载，停止时卸载

每次启动按方案列表的游戏标识从游戏注册表取得游戏系统的类，为每个方案以它的初始状态构造一个游戏系统，全部完成装配并推进到起始时刻后让时钟前进。停止时停住时钟并卸载游戏系统。每次运行因此都从初始状态开始，方案与输入来源可以在两次运行之间更换。观察者依附于游戏系统，随卸载一起移除，重新启动后由消费端重新接入。

### 3. 观察者只读

一个观察者覆盖全部游戏系统。状态采集器按消费端声明的采样周期读取全部游戏系统的状态，对连续量求值并发布样本，每个方案一行；事件采集器由事件源驱动，每条记录带方案序号。读取不影响推进，接入与否不改变模拟结果。输出缓冲只保存最新样本，采样周期由消费端声明决定。

宿主创建状态采集器时把已推进到的时刻交给它读取，作为求值时刻。

### 4. 事件观察者的容量不足时显形失败

事件观察声明包含容量，容量由消费端的数据选择与刷新节奏决定。容量不足说明游戏系统与消费端的节奏协调有误，属于装配错误；写出失败时上报并停止写出，不丢弃事件。

### 5. 宿主执行运行命令，不判断运行状态

运行状态由生命周期管理持有。宿主只把启停命令转给时钟：启动时装载游戏系统并让时钟前进，暂停与恢复只改变时钟是否前进，停止时停住时钟并卸载游戏系统。因此停止与暂停的实际差别落在游戏系统是否装载，时钟本身只回答时间是否前进。

### 6. 执行位置在创建时确定一次

创建参数包含执行位置。宿主据此选择时钟与游戏系统所在线程，以及命令的传输方式。生命周期控制器和渲染器使用同一套接口，两种执行位置下代码一致。

### 7. 输入来源在启动时确定

一次运行的输入来源是实时输入或回放，随启动参数给出，运行中不变。每次启动创建一个[输入模块](../../../core/Input/GameInputModule.md)：实时输入时是缓冲采集器，回放时是回放器。宿主每次推进读到的输入都记入输入录制，停止时返回。两种来源下游戏系统都由宿主按时钟推进，暂停、恢复与观察者的行为相同。

### 8. 缓冲的布局属于它的生产方与消费方

输入缓冲由输入控制器创建，观察输出缓冲由观察者创建，布局由各自的生产方与消费方约定。宿主只传递缓冲。
