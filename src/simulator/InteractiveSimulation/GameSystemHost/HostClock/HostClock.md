# HostClock

## 模块职责

宿主时钟主要负责向游戏系统提供逻辑时间与唤醒，并让模拟系统控制逻辑时间是否前进、以多快前进。

1. 定义逻辑时刻：游戏系统与观察者读到的时间都来自它。
2. 提供唤醒：游戏系统的等待都由它安排与取消。
3. 接受模拟系统的控制：恢复、暂停、设置倍率、拨钟。
4. 隔离平台能力：真实时间、定时器与立即任务都来自可替换的来源。

## 理想结构

```typescript
class HostClock implements Clock {
  // 读时间与唤醒
  now(): TimeValue;
  nowMs(): number;
  setTimeout(delayMs: number, callback: () => void): number;
  clearTimeout(handle: number): void;

  // 模拟系统控制
  get isRunning(): boolean;
  get timeScale(): number;
  resume(): void;
  pause(): void;
  setTimeScale(rate: number): void;
  advanceTo(timeMs: number): void;
  pendingWakeups(): number;
  dispose(): void;
}
```

`HostClockAlarm` 把这份能力接到运行库的 `Alarm` 上，契约来自运行库，单独成文件。平台能力经 `RealTimeSource` 注入，测试替换后时间完全可控。

## 关键设计决策

### 1. 时间值是解析式，不按周期 tick

运行中 `now = 锚点 + 真实经过时间 × 倍率`，暂停时停在锚点。时钟不驱动任何周期回调，只在存在等待者时挂一个真实定时器把到期唤醒投递出去。没有等待者时时间照常前进，只是不需要唤醒任何人。

### 2. 时钟只回答时间是否前进

`isRunning` 是时钟唯一的运行事实。暂停与停止在时钟上是同一件事：时间不前进。运行状态（停止、运行、暂停）由生命周期管理持有，"停止"的实际差别是宿主卸载游戏系统，时钟不参与状态判断。

### 3. 倍率与拨钟在切换时刻结算

运行中修改倍率时先按旧倍率把真实经过时间折算进锚点，再按新倍率重排待唤醒的等待时长。拨钟只在暂停时可用，拨动后触发所有已到期的唤醒，用于批量模拟逐步推进。

### 4. 到期唤醒成批投递

一轮投递只处理开始时已经到期的唤醒，回调中新安排的唤醒留到下一个任务，避免把整条 catch-up 链压进同一个长任务。已经到期的唤醒用立即任务投递；平台的 `MessageChannel` 不受定时器嵌套钳制，优先使用。

### 5. 游戏系统只拿到读的这面

`GameSystemEnvironment.clock` 的类型是游戏系统契约里的 `ClockPort`，只含读时间与安排、取消唤醒，`HostClock` 用结构满足它。恢复、暂停、倍速由模拟系统的宿主与生命周期管理调用，游戏系统拿不到。
