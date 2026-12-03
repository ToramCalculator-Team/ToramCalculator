# GameSystemLifecycleController

## 模块职责

管理游戏系统的运行状态。控制器位于主线程，把用户输入的生命周期指令交给宿主的运行操作，并在确认后更新状态。

运行状态由控制器持有。时钟只回答时间是否前进，不区分暂停与停止；两者的差别由宿主承担——停止时游戏系统被卸载，暂停时保留。

1. 校验指令在当前状态下是否被接受。
2. 把已接受的指令交给宿主的运行操作。
3. 宿主确认后更新状态。
4. 一条指令确认前拒绝下一条指令。

## 理想结构

```typescript
class GameSystemLifecycleController {
  /**
   * 启动游戏系统逻辑时间。
   *
   * @returns 宿主确认操作完成的 Promise
   */
  start(): Promise<void>;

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
   * @returns 宿主确认操作完成的 Promise
   */
  stop(): Promise<void>;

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