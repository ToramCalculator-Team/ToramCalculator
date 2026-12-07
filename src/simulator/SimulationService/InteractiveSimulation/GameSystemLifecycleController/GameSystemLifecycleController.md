# GameSystemLifecycleController

## 模块职责

生命周期控制器主要负责管理游戏系统的运行状态：停止、运行与暂停。

1. 持有运行状态，是运行状态的唯一来源。
2. 判断生命周期指令在当前状态下是否被接受。
3. 让被接受的指令由宿主执行，使运行状态与宿主的实际状态一致。
4. 保证生命周期指令逐条生效。

## 理想结构

```typescript
class GameSystemLifecycleController<TStartOptions = void, TStopResult = void> {
  /**
   * 启动游戏系统逻辑时间。
   *
   * @param options 交给宿主启动操作的参数
   * @returns 宿主确认操作完成的 Promise
   */
  start(options: TStartOptions): Promise<void>;

  /**
   * 暂停游戏系统逻辑时间。
   *
   * @returns 宿主确认操作完成的 Promise
   */
  pause(): Promise<void>;

  /**
   * 恢复游戏系统逻辑时间。
   *
   * @returns 宿主确认操作完成的 Promise
   */
  resume(): Promise<void>;

  /**
   * 停止游戏系统逻辑时间。
   *
   * @returns 宿主停止操作的结果
   */
  stop(): Promise<TStopResult>;

  /**
   * 读取当前运行状态。
   *
   * @returns 宿主已确认的运行状态
   */
  getState(): GameSystemLifecycleState;

  /** 停止状态机。 */
  dispose(): void;
}
```

## 关键设计决策

### 1. 状态转换只有一份定义

状态与转换规则集中在 `GameSystemLifecycleStateGraph`，控制器据此判断指令是否被接受。时钟不解释状态名，只执行宿主转来的前进与停住；控制器是运行状态的唯一持有者。

### 2. 暂停与停止的差别由宿主承担

时钟只回答时间是否前进。停止时宿主卸载游戏系统，暂停时保留；控制器只区分状态名，并把指令交给宿主对应的运行操作。

### 3. 控制器位于主线程

用户的生命周期指令在主线程产生。控制器在主线程持有运行状态，界面可以同步读取；宿主所在的执行位置对控制器透明。

### 4. 状态在宿主确认后更新

控制器把已接受的指令交给宿主的运行操作，宿主确认完成后才更新状态；一条指令确认之前拒绝下一条指令。运行状态因此始终对应宿主已经完成的操作。
