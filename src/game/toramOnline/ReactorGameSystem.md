# ReactorGameSystem

## 模块职责

ReactorGameSystem 是托拉姆物语的游戏系统，也是 [GameSystem](../../simulator/SimulationInstance/GameSystemHost/GameSystem/GameSystem.md) 的 Reactor 实现。它把网络装配、输入采样与状态发布映射到运行库的 tag 与微步上。

1. **网络根**：作为 `App` 的子类，持有游戏层构建的反应器网络。
2. **输入采样**：持有输入采样器，把输入通道接到网络。
3. **状态对象**：维护统一状态对象，每一项逻辑工作完成后更新。
4. **时刻映射**：把运行库的 tag 映射为逻辑时刻，报告当前时刻与下一项工作时刻。
5. **工作边界通知**：在 tag 完成时通知订阅者。

## 理想结构

```typescript
abstract class ReactorGameSystem extends App implements GameSystem {
  /** 网络根：子类构建的反应器网络。 */
  protected root!: Reactor;

  /** 输入采样器：网络内的源反应器。 */
  protected inputSampler!: InputSampler;

  /** 宿主时钟：构造时安装为物理时间源与唤醒源。 */
  protected readonly clock: HostClock;

  /** 统一状态对象。 */
  public abstract readonly state: GameState;
}
```

## 关键设计决策

### 1. 宿主时钟是唯一物理时间源

构造时把运行库的物理时间源与唤醒源都换到宿主时钟上：`setClock` 接管时间门、起始时刻与截止期，`Alarm` 由 [HostClockAlarm](../../simulator/SimulationInstance/GameSystemHost/GameSystem/HostClockAlarm.ts) 转交宿主时钟安排与取消。运行库内不出现真实定时器。

### 2. 启停由时钟决定，系统不提供启停控制

系统的推进只由宿主时钟投递的唤醒驱动：时钟暂停时没有唤醒，逻辑时间不前进；时钟恢复时按剩余时间继续。因此系统自身没有启动、暂停、恢复、停止的方法，这些都由时钟承担。`initialize` 只做一次装配并开始接受唤醒投递，`dispose` 只解除宿主时钟的安装与等待。

### 3. 同一线程只有一个持有者

宿主时钟是进程内唯一的物理时间源。同一线程存在第二个活动的 ReactorGameSystem 时构造直接抛错，销毁时解除持有并恢复运行库时钟。多个游戏系统共享时钟的前提是它们同处一个宿主，由宿主统一驱动。

### 4. 逻辑时刻由 tag 与微步给出

`timeMs` 取自 tag 的时间，`cursor` 取微步序号。同一逻辑时刻内的先后由 `cursor` 表达，观察者与记录器都按这个顺序键解释数据。

### 5. 工作边界在 tag 完成时通知

`App` 只在当前逻辑时间没有后续微步时调用 `_tagComplete`，这里才对订阅者发通知。因此订阅者读到的是同一时刻全部微步结算后的状态，不会读到上游已处理、下游未处理的中间态。
